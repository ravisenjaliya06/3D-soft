# Python imports
import secrets
from datetime import timedelta
from typing import Tuple

# Django imports
from django.conf import settings
from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.mixins import LoginRequiredMixin, UserPassesTestMixin
from django.contrib.auth.models import Group
from django.db.models import QuerySet
from django.http import HttpResponseRedirect, JsonResponse
from django.shortcuts import render
from django.template.loader import render_to_string
from django.urls import reverse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.utils.timezone import now
from django.views import View
from django.views.decorators.csrf import csrf_exempt

# External imports
import jwt
from dotenv import load_dotenv
from jwt import decode as jwt_decode
from rest_framework import viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.renderers import TemplateHTMLRenderer
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.status import (
    HTTP_200_OK,
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_403_FORBIDDEN,
    HTTP_404_NOT_FOUND,
)
from rest_framework.viewsets import ModelViewSet
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

# App imports
from umaboy.constant import GET, POST, PUT
from umaboy.models import Organization, User, UserOrganizationPermission

# Local Imports
from user.constant import (
    ADMIN_REGISTRATION_NOTIFICATION_SUBJECT,
    FORGOT_EMAIL_SUBJECT,
    FORGOT_PASSWORD_TOKEN_EXPIRE_TIME,
    OTP_VERIFICATION_EMAIL_SUBJECT,
    WELCOME_EMAIL_SUBJECT,
)
from user.logger import UserLogger as Logger
from user.serializers import (
    AddUserInOrganizationSerializer,
    AdminLoginSerializer,
    EditUserInOrganizationSerializer,
    LoginSerializer,
    OrganizationSerializer,
    OtpSerializer,
    RequestEmailSerializer,
    SetPasswordSerializer,
    SignupSerializer,
    UserProfileEditSerializer,
    UserProfileSerializer,
)
from user.typing import EmailData
from user.utils import run_background_task, send_email, send_google_chat_notification

# Local imports
from .permissions import AccountManager

load_dotenv()


def _add_username_to_token(token: AccessToken | RefreshToken, user: User) -> None:
    """
    Add username to token payload and clear cache attributes.
    Handles both AccessToken and RefreshToken (including refresh.access_token).
    """
    token.payload["username"] = str(user.username)

    # For RefreshToken, also add username to its access_token
    if hasattr(token, "access_token"):
        token.access_token.payload["username"] = str(user.username)

    # Clear cache attributes to force re-encoding
    cache_attrs = ["_encoded", "_token", "_cached_token", "_str"]
    for cache_attr in cache_attrs:
        if hasattr(token, cache_attr):
            delattr(token, cache_attr)
        # Also clear cache for refresh.access_token if it exists
        if hasattr(token, "access_token") and hasattr(token.access_token, cache_attr):
            delattr(token.access_token, cache_attr)


class UserAuthViewset(ModelViewSet):
    permission_classes = [AllowAny]
    http_method_names = [POST, GET, PUT]
    serializer_class = SignupSerializer

    # Actions that need a logged-in user (the rest are public auth endpoints).
    AUTHENTICATED_ACTIONS = {"profile", "edit_profile", "edit_ghost_permission"}
    # Rate-limit scopes for the public auth endpoints (rates in REST_FRAMEWORK settings).
    THROTTLE_SCOPES = {
        "login": "auth_login",
        "register": "auth_register",
        "send_otp": "auth_otp",
        "verify_user": "auth_otp",
        "send_forgot_password_mail": "auth_otp",
        "set_password": "auth_otp",
    }

    def get_permissions(self: "UserAuthViewset") -> list:
        if self.action in self.AUTHENTICATED_ACTIONS:
            return [IsAuthenticated()]
        return super().get_permissions()

    def get_throttles(self: "UserAuthViewset") -> list:
        scope = self.THROTTLE_SCOPES.get(self.action)
        if not scope:
            return super().get_throttles()
        self.throttle_scope = scope
        return [ScopedRateThrottle()]

    def register(self: "UserAuthViewset", request: Request) -> Response:
        """
        Handle user registration.
        """
        common_info_logger = {
            "function": "register",
            "timestamp": timezone.now().isoformat(),
        }
        Logger.info({"message": "User registration started"} | common_info_logger)
        groups = Group.objects.all().values_list("id", flat=True)
        group_names = Group.objects.all().values_list("name", flat=True)
        serializer = SignupSerializer(
            data=request.data,
            context={"request": request, "groups": groups, "group_names": group_names},
        )
        serializer.is_valid(raise_exception=True)
        user: User = serializer.save()

        refresh = RefreshToken.for_user(user)
        _add_username_to_token(refresh, user)
        user.is_verified = False
        user.save()

        otp, expiration_time = self._generate_otp()
        self._set_user_otp(user, otp, expiration_time)
        Logger.info(
            {
                "message": "User registered",
                "user_id": user.id,
                "email": user.email,
            }
            | common_info_logger
        )
        run_background_task(target=self._send_otp_email, args=(user, otp))
        registration_message = (
            "🟢 *New User Registered*\n"
            "----------------------------------\n"
            f"📧 *Email:* `{user.email}`\n"
            f"👤 *Username:* {user.username}\n"
            f"📅 *Joined:* {user.date_joined.strftime('%Y-%m-%d %H:%M')}\n"
            "----------------------------------"
        )
        run_background_task(
            target=send_google_chat_notification,
            args=(settings.CUSTOMER_ALERT_WEBHOOK_URL, registration_message),
        )
        Logger.info({"message": "User registration completed"} | common_info_logger)
        return Response(
            {
                "message": "User Registration Is Successful. Wait For Admin Approval.",
                "payload": {
                    "user_id": user.id,
                    "email": user.email,
                    "refresh": str(refresh),
                    "access": str(refresh.access_token),  # type: ignore[attr-defined]
                },
            },
            status=HTTP_201_CREATED,
        )

    def verify_user(self: "UserAuthViewset", request: Request) -> Response:
        """
        Validate the OTP for the user.
        """
        common_info_logger = {
            "function": "verify_user",
            "timestamp": timezone.now().isoformat(),
        }
        email = request.data.get("email")
        data_check = User.objects.filter(email=email).first()
        if not data_check:
            Logger.info(
                {
                    "message": "User not found",
                    "email": email,
                }
                | common_info_logger
            )
            return Response({"error": "User not found."}, status=HTTP_404_NOT_FOUND)

        serializer = OtpSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        run_background_task(
            target=self._send_registration_notification_to_admin,
            args=(
                request,
                user,
            ),
        )

        Logger.info(
            {
                "message": "User verified with otp wait for admin approval.",
                "email": user.email,
            }
            | common_info_logger
        )
        return Response(
            {"message": "User verified with otp wait for admin approval."},
            status=HTTP_200_OK,
        )

    def login(self: "UserAuthViewset", request: Request) -> Response:
        """
        Handle user login.
        """
        common_info_logger = {
            "function": "login",
            "timestamp": timezone.now().isoformat(),
        }
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        user: User = serializer.validated_data["user"]

        # Block Login Untill Verified by Admin
        if not user.is_verified:
            return Response(
                {"error": "Your account is pending admin approval."},
                status=HTTP_403_FORBIDDEN,
            )

        refresh = RefreshToken.for_user(user)
        access_token = AccessToken.for_user(user)

        # Add username to both refresh and access token payloads
        _add_username_to_token(refresh, user)
        _add_username_to_token(access_token, user)

        Logger.info(
            {
                "message": "Logged in",
                "user_email": user.email,
            }
            | common_info_logger
        )
        login_message = (
            "🔑 *User Login*\n"
            "----------------------------------\n"
            f"👤 *Name:* {user.get_full_name() or user.username}\n"
            f"📧 *User:* `{user.email}`\n"
            f"🆔 *ID:* `{user.id}`\n"
            "----------------------------------\n"
        )
        run_background_task(
            target=send_google_chat_notification,
            args=(settings.CUSTOMER_ALERT_WEBHOOK_URL, login_message),
        )

        connected_organizations = [
            {"id": org.id, "name": org.name} for org in user.organizations.all()
        ]
        selected_organization = (
            {
                "id": user.selected_organization.id,
                "name": user.selected_organization.name,
            }
            if user.selected_organization
            else None
        )

        return Response(
            {
                "message": "Logged in",
                "payload": {
                    "id": user.id,
                    "username": user.username,
                    "refresh": str(refresh),
                    "access": str(access_token),
                    "email": user.email,
                    "organization": connected_organizations,
                    "selected_organization": selected_organization,
                },
            },
            status=HTTP_200_OK,
        )

    def send_otp(self: "UserAuthViewset", request: Request) -> Response:
        """
        Send mail for forgot password.
        """
        common_info_logger = {
            "function": "send_otp",
            "timestamp": timezone.now().isoformat(),
        }
        serializer = RequestEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user: User = serializer.validated_data
        otp, expiration_time = self._generate_otp()
        self._set_user_otp(user, otp, expiration_time)
        run_background_task(target=self._send_otp_email, args=(user, otp))

        Logger.info(
            {
                "message": "mail Sent to {user.email} for otp.",
                "email": user.email,
            }
            | common_info_logger
        )
        return Response({"message": "Mail sent successfully"}, status=HTTP_200_OK)

    def send_forgot_password_mail(
        self: "UserAuthViewset", request: Request
    ) -> Response:
        """
        Send mail for forgot password.
        """
        common_info_logger = {
            "function": "send_forgot_password_mail",
            "timestamp": timezone.now().isoformat(),
        }
        serializer = RequestEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user: User = serializer.validated_data
        token = AccessToken.for_user(user)
        _add_username_to_token(token, user)
        token.set_exp(lifetime=timedelta(minutes=FORGOT_PASSWORD_TOKEN_EXPIRE_TIME))
        run_background_task(
            target=self._send_forgot_password_email, args=(user, user.email, token)
        )

        Logger.info(
            {
                "message": "mail Sent to {user.email} for forgot password.",
                "email": user.email,
            }
            | common_info_logger
        )
        return Response({"message": "Mail sent successfully"}, status=HTTP_200_OK)

    def set_password(self: "UserAuthViewset", request: Request, token: str) -> Response:
        """
        Set password for user using render and Django messages for errors.
        """
        common_info_logger = {
            "function": "set_password",
            "timestamp": timezone.now().isoformat(),
        }

        if request.method == "GET":
            Logger.info({"message": "Get request", "token": token} | common_info_logger)
            return render(
                request, "setpassword.html", {"token": token, "show_form": True}
            )

        try:
            decoded_token = jwt_decode(token, settings.SECRET_KEY, algorithms=["HS256"])
            user_id = decoded_token.get("user_id")
        except jwt.ExpiredSignatureError:
            Logger.error(
                {"message": "Expired token", "error": "Token has expired"}
                | common_info_logger
            )
            messages.error(request, "Token has expired.")
            return render(
                request, "setpassword.html", {"token": token, "show_form": False}
            )

        get_user = User.objects.filter(id=user_id).first()
        if not get_user:
            Logger.info(
                {"message": "User not found", "user_id": user_id} | common_info_logger
            )
            messages.error(request, "User not found.")
            return render(
                request, "setpassword.html", {"token": token, "show_form": False}
            )

        serializer = SetPasswordSerializer(
            data=request.data, context={"user": get_user}
        )
        if not serializer.is_valid():
            Logger.error(
                {
                    "message": "Validation error",
                    "error": serializer.errors,
                }
                | common_info_logger
            )
            for field in ["non_field_errors", "password", "confirm_password"]:
                if field in serializer.errors:
                    messages.error(request, serializer.errors[field][0])
            return render(
                request, "setpassword.html", {"token": token, "show_form": True}
            )

        user: User = serializer.save()

        Logger.info(
            {
                "message": "User password set successfully",
                "user_id": user.id,
                "email": user.email,
            }
        )
        return HttpResponseRedirect(settings.DASHBOARD_URL)

    def profile(self: "UserAuthViewset", request: Request) -> Response:
        """
        Get user profile.
        """
        user_details = request.user
        serializer = UserProfileSerializer(user_details)
        Logger.info(
            {
                "message": "User profile retrieved",
                "user_id": request.user.id,
                "funcation": "User_profile",
                "timestamp": timezone.now().isoformat(),
            }
        )
        return Response(serializer.data, status=HTTP_200_OK)

    def edit_profile(self: "UserAuthViewset", request: Request) -> Response:
        """
        Edit user profile.
        """
        serializer = UserProfileEditSerializer(instance=request.user, data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=HTTP_400_BAD_REQUEST)

        serializer.save()
        return Response(
            {"message": "profile updated successfully."}, status=HTTP_200_OK
        )

    @action(detail=False, methods=[PUT], url_path="ghost-permission")
    def edit_ghost_permission(self: "UserAuthViewset", request: Request) -> Response:
        """
        Edit ghost access type for a ghost user.
        """
        if not (hasattr(request.user, "is_ghost") and request.user.is_ghost):
            return Response({"error": "Unauthorized"}, status=HTTP_403_FORBIDDEN)

        access_type = request.data.get("ghost_access_type")
        if access_type not in ["view", "full"]:
            return Response(
                {"error": "Invalid access type"}, status=HTTP_400_BAD_REQUEST
            )

        request.user.ghost_access_type = access_type
        request.user.save()
        return Response(
            {"message": "Ghost permission updated successfully."}, status=HTTP_200_OK
        )

    def _generate_otp(self: "UserAuthViewset") -> Tuple[str, timezone]:
        """
        Generate a one-time password (OTP) and its expiration time.
        This method is private and should not be accessed directly from outside the class.
        """
        otp = str(secrets.randbelow(90000) + 10000)
        expiration_time = timezone.now() + timedelta(minutes=10)
        return otp, expiration_time

    def _send_otp_email(self: "UserAuthViewset", user: User, otp: str) -> None:
        """
        Private method to send OTP email.
        """
        context = {
            "user": user,
            "otp": otp,
        }
        email_content = render_to_string("otp.html", context)
        email_data = EmailData(
            sender_email=settings.SENDER_EMAIL,
            sender_password=settings.SENDER_PASSWORD,
            receiver_email=user.email,
            subject=OTP_VERIFICATION_EMAIL_SUBJECT,
            html=email_content,
        )

        return send_email(email_data)

    def _set_user_otp(
        self: "UserAuthViewset", user: User, otp: str, expiration_time: timezone
    ) -> None:
        """
        Set the OTP and its expiration time for the user.
        """
        user.otp = otp
        user.otp_expiration_time = expiration_time
        user.save()

    def _send_registration_notification_to_admin(
        self: "UserAuthViewset", request: Request, user: User
    ) -> None:
        """
        Private method to send registration notification to admin.
        """
        admin_dashboard_url = getattr(request, "admin_dashboard_url_override", None)
        if not admin_dashboard_url:
            admin_dashboard_url = request.build_absolute_uri(reverse("admin_dashboard"))

        context = {
            "user_name": user.name or user.username,
            "user_email": user.email,
            "username": user.username,
            "user_phone": user.phone,
            "date_joined": user.date_joined.strftime("%Y-%m-%d %H:%M:%S"),
            "admin_dashboard_url": admin_dashboard_url,
        }
        email_content = render_to_string("admin_notification.html", context)
        email_data = EmailData(
            sender_email=settings.SENDER_EMAIL,
            sender_password=settings.SENDER_PASSWORD,
            receiver_email=settings.ADMIN_EMAIL,
            subject=ADMIN_REGISTRATION_NOTIFICATION_SUBJECT,
            html=email_content,
        )

        return send_email(email_data)

    def _send_forgot_password_email(
        self: "UserAuthViewset", user: User, email: str, token: str
    ) -> None:
        """
        Private method to send forgot password email.
        """
        context = {
            "email": email,
            "token": token,
            "server_url": settings.SERVER_URL,
        }
        email_content = render_to_string("forgotpassword.html", context)
        email_data = EmailData(
            sender_email=settings.SENDER_EMAIL,
            sender_password=settings.SENDER_PASSWORD,
            receiver_email=user.email,
            subject=FORGOT_EMAIL_SUBJECT,
            html=email_content,
        )

        return send_email(email_data)


class AddUserInOrganizationViewset(ModelViewSet):
    permission_classes = [AccountManager]

    def add_organization_user(
        self: "AddUserInOrganizationViewset", request: Request
    ) -> Response:
        """
        Add user in organization.
        """
        common_info_logger = {
            "user": request.user,
            "function": "add_organization_user",
            "timestamp": timezone.now().isoformat(),
        }
        serializer = AddUserInOrganizationSerializer(
            data=request.data, context={"request": request}
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=HTTP_400_BAD_REQUEST)
        serializer.is_valid(raise_exception=True)
        user: User = serializer.save()

        Logger.info(
            {
                "message": "User added in organization",
                "user_id": user.id,
                "email": user.email,
            }
            | common_info_logger
        )
        token = AccessToken.for_user(user)
        _add_username_to_token(token, user)
        token.set_exp(lifetime=timedelta(days=365 * 100))
        run_background_task(
            target=self._send_welcome_email,
            args=(
                user,
                user.id,
                user.email,
                user.username,
                user.groups,
                token,
                request.user.selected_organization.display_name
                or request.user.selected_organization.name,
            ),
        )
        return Response(
            {
                "message": "User invited in organization",
            },
            status=HTTP_201_CREATED,
        )

    def _send_welcome_email(
        self: "AddUserInOrganizationViewset",
        user: User,
        id: int,
        email: str,
        username: str,
        groups: QuerySet,
        token: str,
        organization_name: str,
    ) -> None:
        """
        Private method to send Welcome email.
        """
        group_names = [group.name for group in groups.all()]
        if len(group_names) > 1:
            formatted_group_names = (
                ", ".join(group_names[:-1]) + " and " + group_names[-1]
            )
        elif group_names:
            formatted_group_names = group_names[0]
        else:
            formatted_group_names = "No groups"

        context = {
            "token": token,
            "user": user,
            "id": id,
            "email": email,
            "username": username,
            "group_names": formatted_group_names,
            "server_url": settings.SERVER_URL,
            "organization_name": organization_name,
        }
        email_content = render_to_string("welcome.html", context)
        email_data = EmailData(
            sender_email=settings.SENDER_EMAIL,
            sender_password=settings.SENDER_PASSWORD,
            receiver_email=user.email,
            subject=WELCOME_EMAIL_SUBJECT,
            html=email_content,
        )

        return send_email(email_data)

    def edit_organization_user_permission(
        self: "AddUserInOrganizationViewset", request: Request, user_id: int
    ) -> Response:
        """
        Edit user in organization.
        """
        user = User.objects.filter(pk=user_id).first()
        if user is None:
            return Response({"error": "User not found."}, status=HTTP_404_NOT_FOUND)

        user_permission = UserOrganizationPermission.objects.filter(
            user=user, organization=request.user.selected_organization
        ).first()
        if user_permission is None:
            return Response(
                {"error": "User not found in the organization."},
                status=HTTP_404_NOT_FOUND,
            )

        serializer = EditUserInOrganizationSerializer(
            instance=user,
            data=request.data,
            context={"user_permission": user_permission},
        )

        if not serializer.is_valid():
            return Response(serializer.errors, status=HTTP_400_BAD_REQUEST)

        serializer.save()
        return Response({"message": "User updated successfully."}, status=HTTP_200_OK)

    def remove_user_from_organization(
        self: "AddUserInOrganizationViewset", request: Request, user_id: str
    ) -> Response:
        """
        Remove a user from the organization.
        """
        user_to_remove = User.objects.filter(id=user_id).first()
        if not user_to_remove:
            return Response({"message": "User not Found"}, status=HTTP_404_NOT_FOUND)

        if not request.user.selected_organization.user.filter(id=user_id).exists():
            return Response(
                {"error": "User not found in the organization."},
                status=HTTP_404_NOT_FOUND,
            )

        request.user.selected_organization.user.remove(user_to_remove)
        UserOrganizationPermission.objects.filter(user=user_id).update(is_deleted=True)
        user_to_remove.is_verified = False
        user_to_remove.save()

        return Response(
            {"message": "User removed from organization successfully."},
            status=HTTP_200_OK,
        )

    def show_organization_users(
        self: "AddUserInOrganizationViewset", request: Request
    ) -> Response:
        organization_user = request.user
        organization = Organization.objects.filter(user=organization_user).first()
        if not organization:
            return Response(
                {"error": "Organization not found."}, status=HTTP_404_NOT_FOUND
            )
        organization_all_users = UserOrganizationPermission.objects.filter(
            organization=organization, is_deleted=False
        ).select_related("user")
        users_data = [
            {
                "id": permission.user.id,
                "email": permission.user.email,
                "username": permission.user.username,
                "name": permission.user.name,
                "is_invited": permission.is_invited,
                "groups": [group.name for group in permission.groups.all()],
            }
            for permission in organization_all_users
        ]

        return Response(
            {
                "message": "Organization users retrieved",
                "users": users_data,
            },
            status=HTTP_200_OK,
        )

    @action(detail=False, methods=[GET])
    def all_organizations(
        self: "AddUserInOrganizationViewset", request: Request
    ) -> Response:
        """
        List all organizations. Accessible only by Ghost Users or Admins.
        """
        if not (
            request.user.is_superuser
            or (hasattr(request.user, "is_ghost") and request.user.is_ghost)
        ):
            return Response({"error": "Unauthorized"}, status=HTTP_403_FORBIDDEN)

        organizations = Organization.objects.all().order_by("name")
        data = [
            {
                "id": str(org.id),
                "name": org.name,
                "display_name": org.display_name,
                "logo": org.logo.url if getattr(org, "logo", None) else None,
            }
            for org in organizations
        ]
        return Response(data, status=HTTP_200_OK)

    def update_organization_details(
        self: "AddUserInOrganizationViewset", request: Request
    ) -> Response:
        """
        Update organization details.
        """
        organization = request.user.selected_organization

        serializer = OrganizationSerializer(
            instance=organization, data=request.data, partial=True
        )

        if not serializer.is_valid():
            return Response(serializer.errors, status=HTTP_400_BAD_REQUEST)

        serializer.save()
        return Response(
            {"message": "Organization details updated successfully."},
            status=HTTP_200_OK,
        )

    def get_organization_details(
        self: "AddUserInOrganizationViewset", request: Request
    ) -> Response:
        """Fetch a single organization for the logged-in user."""
        organization = request.user.selected_organization
        serializer = OrganizationSerializer(organization)
        return Response(serializer.data, status=HTTP_200_OK)


class AdminRequiredMixin(LoginRequiredMixin, UserPassesTestMixin):
    login_url = "admin_login"

    def dispatch(
        self: "AdminRequiredMixin", request: Request, *args, **kwargs
    ) -> Response:
        if request.user.is_authenticated:
            return super().dispatch(request, *args, **kwargs)

        token = request.COOKIES.get(settings.ADMIN_JWT_COOKIE_NAME)
        if token:
            access_token = AccessToken(token)

            user_id = access_token.get("user_id")
            if not user_id:
                return HttpResponseRedirect(reverse(self.login_url))

            user = User.objects.filter(id=user_id, is_superuser=True).first()
            if not user:
                return HttpResponseRedirect(reverse(self.login_url))

            request.user = user
            Logger.info(
                {
                    "message": "Admin authenticated via JWT",
                    "user_id": user.id,
                    "function": "AdminRequiredMixin.dispatch",
                    "timestamp": timezone.now().isoformat(),
                }
            )
            return super().dispatch(request, *args, **kwargs)

        if not request.user.is_authenticated or not request.user.is_superuser:
            return HttpResponseRedirect(reverse(self.login_url))

        return super().dispatch(request, *args, **kwargs)

    def test_func(self: "AdminRequiredMixin") -> bool:
        return self.request.user.is_superuser


class AdminView(viewsets.ViewSet):
    authentication_classes = [SessionAuthentication]
    permission_classes = [AllowAny]
    renderer_classes = [TemplateHTMLRenderer]

    def login_get(self: "AdminView", request: Request) -> render:
        if request.user.is_authenticated and request.user.is_superuser:
            return HttpResponseRedirect(reverse("admin_dashboard"))
        return render(request, "custom_admin/index.html")

    def login_post(self: "AdminView", request: Request) -> Response:
        serializer = AdminLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data["user"]

        if not user.is_superuser:
            return JsonResponse({"error": "Admin access only"}, status=403)

        login(request._request, user)

        access_token = AccessToken.for_user(user)
        _add_username_to_token(access_token, user)

        response = JsonResponse(
            {
                "message": "Login successful",
                "redirect": reverse("admin_dashboard"),
            },
            status=200,
        )

        response.set_cookie(
            key=settings.ADMIN_JWT_COOKIE_NAME,
            value=str(access_token),
            httponly=True,
            # Secure only over HTTPS, so the admin login keeps working on plain-HTTP servers.
            secure=request.is_secure(),
            samesite="Lax",
            max_age=settings.ADMIN_SESSION_TIMEOUT_MINUTES * 60,
        )

        return response

    def logout(self: "AdminView", request: Request) -> Response:
        logout(request)
        response = HttpResponseRedirect(reverse("admin_login"))
        response.delete_cookie(key=settings.ADMIN_JWT_COOKIE_NAME, samesite="Lax")
        Logger.info(
            {
                "message": "Admin logged out successfully",
                "function": "AdminView.logout",
                "timestamp": timezone.now().isoformat(),
            }
        )
        return response

    def dashboard(self: "AdminView", request: Request) -> render:
        if not request.user.is_authenticated or not request.user.is_superuser:
            return render(request, "custom_admin/index.html")

        total_users = User.objects.count()
        pending_users = User.objects.filter(is_verified=False, is_superuser=False)
        total_pending_users = User.objects.filter(
            is_verified=False, is_superuser=False
        ).count()
        active_users = User.objects.filter(
            last_login__gte=now() - timedelta(minutes=10)
        ).count()

        context = {
            "pending_users": pending_users,
            "total_users": total_users,
            "total_pending_users": total_pending_users,
            "active_users": active_users,
        }
        return render(request, "custom_admin/dashboard.html", context)

    def users(self: "AdminView", request: Request) -> render:
        if not request.user.is_authenticated or not request.user.is_superuser:
            return render(request, "custom_admin/index.html")

        approved_users = User.objects.filter(
            is_verified=True, is_superuser=False
        ).order_by("-date_joined")
        return render(
            request, "custom_admin/users.html", {"approved_users": approved_users}
        )

    def ghost_users(self: "AdminView", request: Request) -> render:
        if not request.user.is_authenticated or not request.user.is_superuser:
            return render(request, "custom_admin/index.html")

        ghost_users = User.objects.filter(is_ghost=True).order_by("-date_joined")
        return render(
            request, "custom_admin/ghost_users.html", {"ghost_users": ghost_users}
        )

    @method_decorator(csrf_exempt)
    def toggle_ghost_status(self: "AdminView", request: Request) -> JsonResponse:
        if not request.user.is_authenticated or not request.user.is_superuser:
            return JsonResponse({"error": "Admin access only"}, status=403)

        email = request.POST.get("email")
        is_ghost = request.POST.get("is_ghost") == "true"
        access_type = request.POST.get("access_type", "view")

        user = User.objects.filter(email=email).first()
        if not user:
            return JsonResponse({"error": "User not found"}, status=404)

        user.is_ghost = is_ghost
        user.ghost_access_type = access_type
        # Ghost users must be verified to log in
        if is_ghost:
            user.is_verified = True
        user.save()

        # Send webhook notification when ghost user is created
        if is_ghost:
            ghost_message = (
                "🔑 *Ghost User Created*\n"
                "----------------------------------\n"
                f"👤 *Name:* {user.get_full_name() or user.username}\n"
                f"📧 *User:* `{user.email}`\n"
                f"🆔 *ID:* `{user.id}`\n"
                "----------------------------------\n"
            )
            run_background_task(
                target=send_google_chat_notification,
                args=(settings.CUSTOMER_ALERT_WEBHOOK_URL, ghost_message),
            )

        return JsonResponse({"message": "Ghost status updated successfully"})


@method_decorator(csrf_exempt, name="dispatch")
class ApproveUserView(AdminRequiredMixin, View):
    def post(self: "ApproveUserView", request: Request, user_id: str) -> JsonResponse:
        # Check both POST/data and GET for flexibility, but prefer POST for state-changing actions
        is_approved = request.POST.get("is_approved") or request.GET.get("is_approved")

        user = User.objects.filter(id=user_id).first()
        if not user:
            return JsonResponse({"error": "User not found"}, status=404)

        if is_approved == "true":
            user.is_verified = True
            user.save()
            # Send notification email if needed here
            return HttpResponseRedirect(reverse("admin_dashboard"))

        user.delete()
        return HttpResponseRedirect(reverse("admin_dashboard"))
