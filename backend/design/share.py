"""
Client share links: a frozen copy of a design (3D model, total, quotation PDF)
that anyone holding the link can open, without signing in, until it expires.
"""

# Python imports
import secrets
import uuid
from datetime import timedelta
from decimal import Decimal, InvalidOperation

# Django imports
from django.http import FileResponse
from django.utils import timezone

# External imports
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.status import (
    HTTP_200_OK,
    HTTP_201_CREATED,
    HTTP_204_NO_CONTENT,
    HTTP_400_BAD_REQUEST,
    HTTP_404_NOT_FOUND,
)
from rest_framework.views import APIView

# App imports
from design.models import Design, DesignShare
from user.permissions import Designer

SHARE_DAYS = 30
MAX_MODEL_BYTES = 60 * 1024 * 1024
MAX_PDF_BYTES = 10 * 1024 * 1024


def _owner_view(share: DesignShare) -> dict:
    return {
        "id": str(share.id),
        "token": share.token,
        "created_at": share.created_at,
        "expires_at": share.expires_at,
    }


def _not_found(detail: str) -> Response:
    return Response({"detail": detail}, status=HTTP_404_NOT_FOUND)


class DesignShareView(APIView):
    """List and create the links of one design (signed-in team members)."""

    permission_classes = [IsAuthenticated, Designer]
    parser_classes = [MultiPartParser]

    def _design(self: "DesignShareView", request: Request, design_id: uuid.UUID):
        return Design.objects.filter(
            id=design_id, organization=request.user.selected_organization
        ).first()

    def get(self: "DesignShareView", request: Request, design_id: uuid.UUID) -> Response:
        design = self._design(request, design_id)
        if not design:
            return _not_found("Design not found")
        shares = design.shares.filter(expires_at__gt=timezone.now()).order_by(
            "-created_at"
        )
        return Response([_owner_view(s) for s in shares], status=HTTP_200_OK)

    def post(self: "DesignShareView", request: Request, design_id: uuid.UUID) -> Response:
        design = self._design(request, design_id)
        if not design:
            return _not_found("Design not found")

        model = request.FILES.get("model")
        pdf = request.FILES.get("pdf")
        try:
            total = Decimal(str(request.data.get("total"))).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            total = None

        error = None
        if not model or model.read(4) != b"glTF" or model.size > MAX_MODEL_BYTES:
            error = "The 3D model is missing, invalid or larger than 60 MB."
        elif not pdf or pdf.read(4) != b"%PDF" or pdf.size > MAX_PDF_BYTES:
            error = "The quotation PDF is missing or invalid."
        elif total is None or not total.is_finite() or not 0 <= total < 10**10:
            error = "The total is invalid."
        if error:
            return Response({"detail": error}, status=HTTP_400_BAD_REQUEST)

        model.seek(0)
        pdf.seek(0)
        # Random names: the files must not be guessable under /media/.
        model.name = f"{uuid.uuid4().hex}.glb"
        pdf.name = f"{uuid.uuid4().hex}.pdf"
        share = DesignShare.objects.create(
            design=design,
            token=secrets.token_urlsafe(32),
            title=design.design_name or "Design",
            company=str(request.data.get("company") or "")[:150],
            total=total,
            model_file=model,
            pdf_file=pdf,
            expires_at=timezone.now() + timedelta(days=SHARE_DAYS),
        )
        return Response(_owner_view(share), status=HTTP_201_CREATED)


class DesignShareDeleteView(APIView):
    """Turn a link off: the record and its files are removed."""

    permission_classes = [IsAuthenticated, Designer]

    def delete(
        self: "DesignShareDeleteView", request: Request, share_id: uuid.UUID
    ) -> Response:
        share = DesignShare.objects.filter(
            id=share_id, design__organization=request.user.selected_organization
        ).first()
        if not share:
            return _not_found("Link not found")
        share.model_file.delete(save=False)
        share.pdf_file.delete(save=False)
        share.delete()
        return Response(status=HTTP_204_NO_CONTENT)


class PublicShareView(APIView):
    """What the client sees. No sign-in: the unguessable token is the key."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self: "PublicShareView", request: Request, token: str, part: str = ""):
        share = (
            DesignShare.objects.filter(token=token, expires_at__gt=timezone.now())
            .exclude(design__status="Deleted")
            .first()
        )
        if not share:
            return _not_found("This link has expired or was turned off.")

        if part == "model":
            response = FileResponse(
                share.model_file.open("rb"), content_type="model/gltf-binary"
            )
        elif part == "pdf":
            response = FileResponse(
                share.pdf_file.open("rb"),
                content_type="application/pdf",
                as_attachment=True,
                filename="Quotation.pdf",
            )
        else:
            response = Response(
                {
                    "title": share.title,
                    "company": share.company,
                    "total": str(share.total),
                    "expires_at": share.expires_at,
                },
                status=HTTP_200_OK,
            )
        response["Cache-Control"] = "no-store"
        return response
