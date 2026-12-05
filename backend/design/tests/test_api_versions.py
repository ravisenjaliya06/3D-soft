# Django imports
from django.urls import reverse

# External imports
import pytest
from rest_framework import status

# App imports
from design.models import DesignCatalog, DesignVersion
from tests.model_factory import new_design_version
from tests.testing import DEFAULT_DATABASE, APIBaseTestCase


@pytest.mark.django_db
class DesignVersionsAPITestCase(APIBaseTestCase):
    databases = {DEFAULT_DATABASE}

    def test_get_design_versions_list(self: "DesignVersionsAPITestCase") -> None:
        version1 = new_design_version(database=DEFAULT_DATABASE, design=self.design)
        version2 = new_design_version(database=DEFAULT_DATABASE, design=self.design)

        response = self.client.get(
            reverse("design_versions"),
            format="json",
            headers=self.get_headers,
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsInstance(response.data, list)
        self.assertGreaterEqual(len(response.data), 2)
        version_ids = [v["id"] for v in response.data]
        self.assertIn(str(version1.id), version_ids)
        self.assertIn(str(version2.id), version_ids)

    def test_get_design_versions_empty_list(self: "DesignVersionsAPITestCase") -> None:
        DesignVersion.objects.filter(design__organization=self.organization).delete()
        response = self.client.get(
            reverse("design_versions"),
            format="json",
            headers=self.get_headers,
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsInstance(response.data, list)
        self.assertEqual(len(response.data), 0)

    def test_get_design_versions_filtered_by_organization(
        self: "DesignVersionsAPITestCase",
    ) -> None:
        version1 = new_design_version(database=DEFAULT_DATABASE, design=self.design)
        response = self.client.get(
            reverse("design_versions"),
            format="json",
            headers=self.get_headers,
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        version_ids = [v["id"] for v in response.data]
        self.assertIn(str(version1.id), version_ids)

    def test_create_design_catalog_creates_version_when_not_library(
        self: "DesignVersionsAPITestCase",
    ) -> None:
        payload = {
            "design_id": str(self.design.id),
            "items": [
                {
                    "id": "B",
                    "name": "Plank B",
                    "type": "plank",
                    "dimensions": {"width": 11, "height": 22, "depth": 4},
                }
            ],
        }
        resp = self.client.post(
            reverse("design_catalogs"),
            data=payload,
            format="json",
            headers=self.get_headers,
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertIsNotNone(resp.data.get("version_id"))

    def test_save_with_version_id_overwrites_latest_version_only(
        self: "DesignVersionsAPITestCase",
    ) -> None:
        headers = self.get_headers  # the token is only added on the first read

        def save(name: str, **extra) -> object:
            return self.client.post(
                reverse("design_catalogs") + "?is_library=false",
                data={
                    "design_id": str(self.design.id),
                    "items": [{"id": "A", "name": name, "type": "plank"}],
                    **extra,
                },
                format="json",
                headers=headers,
            )

        first = save("one")
        version_id = str(first.data["version_id"])
        count = DesignVersion.objects.filter(design=self.design).count()

        again = save("two", version_id=version_id)
        self.assertEqual(again.status_code, status.HTTP_201_CREATED)
        self.assertEqual(str(again.data["version_id"]), version_id)
        self.assertEqual(DesignVersion.objects.filter(design=self.design).count(), count)
        names = DesignCatalog.objects.filter(version_id=version_id)
        self.assertEqual([c.name for c in names], ["two"])

        save("newer")
        stale = save("three", version_id=version_id)
        self.assertEqual(stale.status_code, status.HTTP_400_BAD_REQUEST)
        names = DesignCatalog.objects.filter(version_id=version_id)
        self.assertEqual([c.name for c in names], ["two"])

    def test_rename_version(self: "DesignVersionsAPITestCase") -> None:
        version = new_design_version(database=DEFAULT_DATABASE, design=self.design)
        headers = self.get_headers
        url = reverse("design_version_name", args=[version.id])

        def rename(name: str) -> object:
            return self.client.put(url, {"name": name}, format="json", headers=headers)

        self.assertEqual(rename("  Client option A  ").status_code, status.HTTP_200_OK)
        version.refresh_from_db()
        self.assertEqual(version.name, "Client option A")

        self.assertEqual(rename("x" * 101).status_code, status.HTTP_400_BAD_REQUEST)

        rename("")
        version.refresh_from_db()
        self.assertEqual(version.name, self.design.design_name)
