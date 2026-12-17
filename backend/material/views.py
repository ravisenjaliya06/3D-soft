# Python imports
import math
from typing import Optional

# Django imports
from django.db.models.query import QuerySet

# External imports
from rest_framework import viewsets
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.status import HTTP_200_OK, HTTP_400_BAD_REQUEST, HTTP_404_NOT_FOUND

# App imports
from design.models import DesignCatalog
from umaboy.constant import DELETE, GET, POST, PUT
from user.permissions import MaterialEditor

# Local imports
from .models import Company, FinishesLibrary, Material
from .pagination import StandardResultsSetPagination
from .serializers import (
    CompanySerializer,
    FinishesLibrarySerializer,
    MaterialSerializer,
)


class CompanyViewSet(viewsets.ModelViewSet):
    permission_classes = [MaterialEditor]
    serializer_class = CompanySerializer
    http_method_names = [GET, POST, PUT, DELETE]
    lookup_field = "id"
    lookup_url_kwarg = "uuid"

    def get_queryset(self: "CompanyViewSet") -> QuerySet[Company]:
        return Company.objects.filter(
            organization=self.request.user.selected_organization
        )


class FinishesLibraryListAPIView(viewsets.ModelViewSet):
    permission_classes = [MaterialEditor]
    serializer_class = FinishesLibrarySerializer
    pagination_class = StandardResultsSetPagination
    http_method_names = [GET, POST]

    def get_queryset(self: "FinishesLibraryListAPIView") -> QuerySet[FinishesLibrary]:
        type = self.request.query_params.get("type")
        qs = FinishesLibrary.objects.filter(
            organization=self.request.user.selected_organization, is_deleted=False
        )

        if type:
            qs = qs.filter(type=type)
        return qs

    def perform_create(
        self: "FinishesLibraryListAPIView", serializer: FinishesLibrarySerializer
    ) -> None:
        serializer.save(organization=self.request.user.selected_organization)


class MaterialViewSet(viewsets.ModelViewSet):
    permission_classes = [MaterialEditor]
    serializer_class = MaterialSerializer
    lookup_field = "id"

    def get_queryset(self: "MaterialViewSet") -> QuerySet[Material]:
        company_id = self.kwargs.get("company_id")
        material_type = self.request.query_params.get("type")
        qs = Material.objects.filter(
            organization=self.request.user.selected_organization,
            is_deleted=False,
            is_catalog=False,
        )

        if material_type:
            qs = qs.filter(type=material_type, company__isnull=True)

        if company_id:
            qs = qs.filter(company_id=company_id)

        return qs

    def perform_create(self: "MaterialViewSet", serializer: MaterialSerializer) -> None:
        company_id = self.kwargs.get("company_id")
        organization = self.request.user.selected_organization
        if company_id:
            serializer.save(company_id=company_id, organization=organization)
        else:
            serializer.save(organization=organization)


def _price_key(value: object) -> str:
    """Name used to match a price-list row to a material: lower case, single spaces."""
    return " ".join(str(value or "").lower().replace("_", " ").split())


def _price_number(value: object) -> Optional[float]:
    """A price cell as a number; None when empty or not a number (₹ and commas allowed)."""
    if value is None:
        return None
    text = str(value).replace(",", "").replace("₹", "").replace("Rs.", "").strip()
    if not text:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    return number if math.isfinite(number) and number >= 0 else None


PRICE_FIELDS = ("sell_price", "default_cost", "default_tax_rate")


class MaterialPriceImportViewSet(viewsets.ViewSet):
    """
    Price list import (supplier Excel / CSV, read in the browser).
    POST {"rows": [{"name", "company"?, "sell_price"?, "default_cost"?, "default_tax_rate"?}],
          "apply": bool}
    Rows are matched to the organization's materials by name (and company when given).
    With apply false nothing is saved: the answer only shows what would change.
    """

    permission_classes = [MaterialEditor]

    def create(self: "MaterialPriceImportViewSet", request: Request) -> Response:
        rows = request.data.get("rows")
        if not isinstance(rows, list) or not rows:
            return Response({"error": "No rows to import."}, status=HTTP_400_BAD_REQUEST)
        if len(rows) > 5000:
            return Response(
                {"error": "At most 5000 rows at a time."}, status=HTTP_400_BAD_REQUEST
            )
        apply = bool(request.data.get("apply"))

        materials = (
            Material.objects.filter(
                organization=request.user.selected_organization,
                is_deleted=False,
                is_catalog=False,
            )
            .select_related("company")
            .prefetch_related("properties")
        )
        by_name: dict = {}
        for material in materials:
            by_name.setdefault(_price_key(material.name), []).append(material)

        updated, unchanged, not_found, ambiguous = [], [], [], []
        for index, row in enumerate(rows):
            if not isinstance(row, dict):
                continue
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            candidates = by_name.get(_price_key(name), [])
            company = _price_key(row.get("company"))
            if company and len(candidates) > 1:
                same = [
                    m for m in candidates if m.company and _price_key(m.company.name) == company
                ]
                candidates = same or candidates
            line = {"row": index + 1, "name": name}
            if not candidates:
                not_found.append(line)
                continue
            if len(candidates) > 1:
                ambiguous.append({**line, "count": len(candidates)})
                continue

            material = candidates[0]
            props = material.properties.all()
            prop = props[0] if len(props) else None
            if prop is None:
                not_found.append({**line, "reason": "no properties"})
                continue

            changes = {}
            for field in PRICE_FIELDS:
                value = _price_number(row.get(field))
                if value is not None and abs((getattr(prop, field) or 0) - value) > 1e-6:
                    changes[field] = {"from": getattr(prop, field) or 0, "to": value}
            line.update(
                {
                    "id": str(material.id),
                    "material": material.name,
                    "type": material.type,
                    "company": material.company.name if material.company else "",
                    "changes": changes,
                }
            )
            if not changes:
                unchanged.append(line)
                continue
            if apply:
                for field, change in changes.items():
                    setattr(prop, field, change["to"])
                prop.save(update_fields=list(changes.keys()))
            updated.append(line)

        return Response(
            {
                "applied": apply,
                "updated": updated,
                "unchanged": unchanged,
                "not_found": not_found,
                "ambiguous": ambiguous,
            },
            status=HTTP_200_OK,
        )


class CatalogPartMaterialViewSet(viewsets.ViewSet):
    permission_classes = [MaterialEditor]

    def update(
        self: "CatalogPartMaterialViewSet",
        request: Request,
        part_id: Optional[str] = None,
    ) -> Response:
        """
        Replace or clear the material assigned to a catalog part.

        Request body:
          - material_id: UUID or null

        Behavior:
          - If material_id is a UUID, replace existing assignment(s) with this material.
          - If material_id is null, clear all assigned materials for the part.
        """
        if part_id is None:
            return Response(
                {"detail": "Part ID is required."}, status=HTTP_400_BAD_REQUEST
            )

        try:
            catalog_part = DesignCatalog.objects.get(
                id=part_id, organization=request.user.selected_organization
            )
        except DesignCatalog.DoesNotExist:
            return Response(
                {"detail": "Catalog part not found."}, status=HTTP_404_NOT_FOUND
            )

        material_id = request.data.get("material_id", None)

        if material_id is None:
            # Clear assignments
            catalog_part.materials.clear()
            return Response(
                {"detail": "Material unassigned successfully."}, status=HTTP_200_OK
            )

        # Assign/replace with the provided material
        try:
            material = Material.objects.get(
                id=material_id,
                organization=request.user.selected_organization,
                is_deleted=False,
            )
        except Material.DoesNotExist:
            return Response(
                {"detail": "Material not found."}, status=HTTP_404_NOT_FOUND
            )

        # Replace any existing with only this material for now (quick, deterministic behavior)
        # Preserve other material types; replace only this material's type
        existing_materials = list(
            catalog_part.materials.filter(
                organization=request.user.selected_organization, is_deleted=False
            )
        )
        preserved_materials = [m for m in existing_materials if m.type != material.type]
        catalog_part.materials.set([*preserved_materials, material])
        return Response(
            {"detail": "Material assigned successfully."}, status=HTTP_200_OK
        )
