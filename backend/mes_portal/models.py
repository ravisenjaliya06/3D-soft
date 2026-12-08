# Python imports
import uuid

# Django imports
from django.conf import settings
from django.db import models

# App imports
from design.models import Design


class PhaseChoices(models.TextChoices):
    """
    Panel Cutting: Indicates the status of the panel cutting stage.
    Engineering: Indicates the status of the engineering phase.
    CNC: Indicates the status of the CNC machining phase.
    Packaging: Indicates the status of the packaging phase.
    Shipment: Indicates the status of the shipment phase.
    """

    PANEL_CUTTING = "Panel Cutting"
    ENGINEERING = "Engineering"
    CNC = "CNC"
    PACKAGING = "Packaging"
    SHIPMENT = "Shipment"
    IN_PROGRESS = "In Progress"
    COMPLETED = "Completed"


class WorkOrder(models.Model):
    """
    Work Order is a blueprint that tracks and manages task.
    id (uuid): The unique id of the workorder.
    Design (Foreign key): The design file associated with the work order.
    code: Code is unique identifier for work order.
    Name: Edit the name of the work order.
    Client Name: Update the name of the client associated with the work order.
    Description: Modify the description of the work order to provide more details or specific requirements.
    Delivery Date: Use the calendar picker to choose a new delivery date for the work order.
    Phase: Represent key stages in the lifecycle of a manufacturing or production work order.
    Status: Represent the overall progress of a work order
    """

    id = models.UUIDField(
        default=uuid.uuid4, editable=False, primary_key=True, unique=True
    )
    design = models.ForeignKey(Design, on_delete=models.CASCADE, null=True)
    name = models.CharField(max_length=100)
    client_name = models.CharField(max_length=100)
    description = models.TextField(max_length=255)
    delivery_date = models.DateField()
    phase = models.CharField(
        max_length=20, choices=PhaseChoices.choices, default=PhaseChoices.IN_PROGRESS
    )
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self: "WorkOrder") -> str:
        return f"{self.name}"


class ProductionStage(models.TextChoices):
    """Shop-floor stages a panel goes through, in order."""

    CUTTING = "Cutting"
    EDGE_BANDING = "Edge banding"
    CNC = "CNC"
    PACKING = "Packing"
    DISPATCH = "Dispatch"


class ProductionTrack(models.Model):
    """
    Production tracking for one design.
    parts: the board parts printed on the panel labels
           ([{"no", "name", "cabinet", "size", "material"}]), saved when labels are made.
    Dispatch details: vehicle, driver, when it left, when it was delivered and who received it.
    """

    id = models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True)
    design = models.OneToOneField(
        Design, on_delete=models.CASCADE, related_name="production_track"
    )
    project_number = models.CharField(max_length=50, blank=True, default="")
    parts = models.JSONField(default=list, blank=True)
    vehicle_no = models.CharField(max_length=30, blank=True, default="")
    driver_name = models.CharField(max_length=100, blank=True, default="")
    driver_phone = models.CharField(max_length=20, blank=True, default="")
    dispatched_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    received_by = models.CharField(max_length=100, blank=True, default="")
    note = models.TextField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self: "ProductionTrack") -> str:
        return f"Production of {self.design_id}"


class PartScan(models.Model):
    """One part reaching one stage (a QR scan or a tick on the screen)."""

    id = models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True)
    track = models.ForeignKey(
        ProductionTrack, on_delete=models.CASCADE, related_name="scans"
    )
    part_no = models.CharField(max_length=20)
    stage = models.CharField(max_length=20, choices=ProductionStage.choices)
    box_no = models.PositiveIntegerField(null=True, blank=True)
    scanned_at = models.DateTimeField(auto_now_add=True)
    scanned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )

    class Meta:
        unique_together = ("track", "part_no", "stage")
        ordering = ["-scanned_at"]

    def __str__(self: "PartScan") -> str:
        return f"{self.part_no} {self.stage}"
