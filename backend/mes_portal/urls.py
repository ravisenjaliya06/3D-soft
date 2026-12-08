# Django imports
from django.urls import path

# App imports
from mes_portal.views import ProductionViewSet, WorkOrderViewSet

urlpatterns = [
    path(
        "work_order/",
        WorkOrderViewSet.as_view({"get": "list", "post": "create"}),
        name="workorder-create",
    ),
    path(
        "work_order/<uuid:pk>/",
        WorkOrderViewSet.as_view({"put": "update", "delete": "destroy"}),
        name="workorder-detail",
    ),
    path(
        "production/",
        ProductionViewSet.as_view({"get": "list"}),
        name="production-list",
    ),
    path(
        "production/<uuid:design_id>/",
        ProductionViewSet.as_view({"get": "retrieve"}),
        name="production-detail",
    ),
    path(
        "production/<uuid:design_id>/parts/",
        ProductionViewSet.as_view({"put": "parts"}),
        name="production-parts",
    ),
    path(
        "production/<uuid:design_id>/scan/",
        ProductionViewSet.as_view({"post": "scan"}),
        name="production-scan",
    ),
    path(
        "production/<uuid:design_id>/delivery/",
        ProductionViewSet.as_view({"put": "delivery"}),
        name="production-delivery",
    ),
]
