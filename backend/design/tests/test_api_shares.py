# Python imports
import tempfile
from datetime import timedelta

# Django imports
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

# External imports
import pytest
from rest_framework import status
from rest_framework.test import APIClient

# App imports
from design.models import DesignShare
from tests.testing import DEFAULT_DATABASE, APIBaseTestCase


@pytest.mark.django_db
@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class DesignShareAPITestCase(APIBaseTestCase):
    databases = {DEFAULT_DATABASE}

    def test_share_link_lifecycle(self: "DesignShareAPITestCase") -> None:
        token_header = self.get_headers["Authorization"]
        auth = {"Authorization": token_header}
        url = reverse("design_shares", args=[self.design.id])
        public = APIClient()  # a client who never signed in

        def create(model: bytes = b"glTF-data") -> object:
            return self.client.post(
                url,
                {
                    "model": SimpleUploadedFile("m.glb", model),
                    "pdf": SimpleUploadedFile("q.pdf", b"%PDF-data"),
                    "total": "1250.5",
                    "company": "Acme",
                },
                format="multipart",
                headers=auth,
            )

        self.assertEqual(
            create(b"<html>").status_code, status.HTTP_400_BAD_REQUEST
        )
        self.assertEqual(public.get(url).status_code, status.HTTP_401_UNAUTHORIZED)

        made = create()
        self.assertEqual(made.status_code, status.HTTP_201_CREATED)
        token = made.data["token"]
        self.assertEqual(len(self.client.get(url, headers=auth).data), 1)

        shown = public.get(reverse("public_share", args=[token]))
        self.assertEqual(shown.status_code, status.HTTP_200_OK)
        self.assertEqual(
            sorted(shown.data), ["company", "expires_at", "title", "total"]
        )
        self.assertEqual(shown.data["total"], "1250.50")
        model = public.get(reverse("public_share_model", args=[token]))
        self.assertEqual(b"".join(model.streaming_content), b"glTF-data")

        DesignShare.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
        for name in ("public_share", "public_share_model", "public_share_pdf"):
            response = public.get(reverse(name, args=[token]))
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        removed = self.client.delete(
            reverse("design_share_delete", args=[made.data["id"]]), headers=auth
        )
        self.assertEqual(removed.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(DesignShare.objects.exists())
