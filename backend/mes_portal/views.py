# Python imports
from datetime import datetime
from typing import Optional

# Django imports
from django.db.models import QuerySet
from django.utils import timezone
from django.utils.dateparse import parse_datetime

# External imports
from rest_framework import filters, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.status import HTTP_200_OK, HTTP_400_BAD_REQUEST, HTTP_404_NOT_FOUND

# App imports
from design.models import Design
from mes_portal.filters import WorkOrderFilter
from mes_portal.models import PartScan, ProductionStage, ProductionTrack, WorkOrder
from mes_portal.serializers import WorkOrderSerializer
from umaboy.constant import DELETE, GET, POST, PUT
from user.permissions import MesEditor


class WorkOrderViewSet(viewsets.ModelViewSet):
    def get_queryset(self: "WorkOrderViewSet") -> QuerySet[WorkOrder]:
        return WorkOrder.objects.filter(
            design__organization=self.request.user.selected_organization
        ).distinct()

    permission_classes = [MesEditor]
    serializer_class = WorkOrderSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["name", "client_name", "code"]
    http_method_names = [GET, POST, PUT, DELETE]
    filterset_class = WorkOrderFilter


STAGES = [choice.value for choice in ProductionStage]
DELIVERY_TEXT_FIELDS = ("vehicle_no", "driver_name", "driver_phone", "received_by", "note")


def _stage_counts(track: ProductionTrack) -> dict:
    counts = {stage: 0 for stage in STAGES}
    for scan in track.scans.all():
        counts[scan.stage] = counts.get(scan.stage, 0) + 1
    return counts


def _summary(track: ProductionTrack) -> dict:
    return {
        "design": str(track.design_id),
        "design_name": track.design.design_name,
        "project_number": track.project_number,
        "total": len(track.parts or []),
        "counts": _stage_counts(track),
        "dispatched_at": track.dispatched_at,
        "delivered_at": track.delivered_at,
        "updated_at": track.updated_at,
    }


def _detail(track: ProductionTrack) -> dict:
    data = _summary(track)
    data.update(
        {
            "parts": track.parts or [],
            "scans": [
                {
                    "part_no": s.part_no,
                    "stage": s.stage,
                    "box_no": s.box_no,
                    "scanned_at": s.scanned_at,
                    "scanned_by": (s.scanned_by.get_full_name() or s.scanned_by.username)
                    if s.scanned_by
                    else "",
                }
                for s in track.scans.all()
            ],
            **{field: getattr(track, field) for field in DELIVERY_TEXT_FIELDS},
        }
    )
    return data


def _when(value: object) -> Optional[datetime]:
    """ISO date-time from the form, made time-zone aware; None when empty."""
    if not value:
        return None
    try:
        parsed = parse_datetime(str(value))
    except ValueError:  # right shape, impossible date such as month 13
        return None
    if parsed and timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed)
    return parsed


class ProductionViewSet(viewsets.ViewSet):
    """
    Shop-floor tracking per design: which panel reached which stage, packing boxes, dispatch.
    Anyone in the organization may scan, so workers do not need the MES editor role.
    """

    permission_classes = [IsAuthenticated]

    def _track(
        self: "ProductionViewSet", request: Request, design_id: str
    ) -> Optional[ProductionTrack]:
        design = Design.objects.filter(
            id=design_id, organization=request.user.selected_organization
        ).first()
        if not design:
            return None
        track, _ = ProductionTrack.objects.get_or_create(design=design)
        return track

    def list(self: "ProductionViewSet", request: Request) -> Response:
        tracks = (
            ProductionTrack.objects.filter(
                design__organization=request.user.selected_organization
            )
            .select_related("design")
            .prefetch_related("scans")
        )
        return Response([_summary(t) for t in tracks], status=HTTP_200_OK)

    def retrieve(self: "ProductionViewSet", request: Request, design_id: str) -> Response:
        track = self._track(request, design_id)
        if not track:
            return Response({"error": "Design not found."}, status=HTTP_404_NOT_FOUND)
        return Response(_detail(track), status=HTTP_200_OK)

    def parts(self: "ProductionViewSet", request: Request, design_id: str) -> Response:
        """Saves the part list printed on the labels (called when labels are downloaded)."""
        track = self._track(request, design_id)
        if not track:
            return Response({"error": "Design not found."}, status=HTTP_404_NOT_FOUND)
        parts = request.data.get("parts")
        if not isinstance(parts, list):
            return Response({"error": "parts must be a list."}, status=HTTP_400_BAD_REQUEST)
        track.parts = [
            {
                key: str(p.get(key, ""))[:120]
                for key in ("no", "name", "cabinet", "size", "material")
            }
            for p in parts[:5000]
            if isinstance(p, dict) and p.get("no")
        ]
        track.project_number = str(request.data.get("project_number") or "")[:50]
        track.save(update_fields=["parts", "project_number", "updated_at"])
        return Response(_summary(track), status=HTTP_200_OK)

    def scan(self: "ProductionViewSet", request: Request, design_id: str) -> Response:
        """
        Marks a part at a stage. part may be the label's QR text
        (PHINX|number|P-001|...) or just the part number. undo: true removes the mark.
        """
        track = self._track(request, design_id)
        if not track:
            return Response({"error": "Design not found."}, status=HTTP_404_NOT_FOUND)

        stage = request.data.get("stage")
        if stage not in STAGES:
            return Response({"error": "Unknown stage."}, status=HTTP_400_BAD_REQUEST)

        text = str(request.data.get("part") or "").strip()
        fields = text.split("|")
        if len(fields) >= 3 and fields[0].upper() == "PHINX":
            number, part_no = fields[1].strip(), fields[2].strip().upper()
            if number and track.project_number and number != track.project_number:
                return Response(
                    {"error": f"This label is from another project ({number})."},
                    status=HTTP_400_BAD_REQUEST,
                )
        else:
            part_no = text.upper()
            if part_no.isdigit():
                part_no = f"P-{int(part_no):03d}"
        known = {p.get("no") for p in track.parts or []}
        if not part_no or (known and part_no not in known):
            return Response(
                {"error": f"Part {part_no or '?'} is not in this design."},
                status=HTTP_400_BAD_REQUEST,
            )

        if request.data.get("undo"):
            PartScan.objects.filter(track=track, part_no=part_no, stage=stage).delete()
            track.save(update_fields=["updated_at"])
            return Response(_detail(track), status=HTTP_200_OK)

        box_no = request.data.get("box_no")
        try:
            box_no = int(box_no) if box_no not in (None, "") else None
        except (TypeError, ValueError):
            box_no = None
        scan, created = PartScan.objects.get_or_create(
            track=track,
            part_no=part_no,
            stage=stage,
            defaults={"box_no": box_no, "scanned_by": request.user},
        )
        if not created and box_no is not None and scan.box_no != box_no:
            scan.box_no = box_no
            scan.save(update_fields=["box_no"])
        track.save(update_fields=["updated_at"])
        data = _detail(track)
        data["last"] = {"part_no": part_no, "stage": stage, "already": not created}
        return Response(data, status=HTTP_200_OK)

    def delivery(self: "ProductionViewSet", request: Request, design_id: str) -> Response:
        """Saves the dispatch / delivery details."""
        track = self._track(request, design_id)
        if not track:
            return Response({"error": "Design not found."}, status=HTTP_404_NOT_FOUND)
        for field in DELIVERY_TEXT_FIELDS:
            if field in request.data:
                limit = track._meta.get_field(field).max_length or 2000
                setattr(track, field, str(request.data.get(field) or "")[:limit])
        for field in ("dispatched_at", "delivered_at"):
            if field in request.data:
                setattr(track, field, _when(request.data.get(field)))
        track.save()
        return Response(_detail(track), status=HTTP_200_OK)
