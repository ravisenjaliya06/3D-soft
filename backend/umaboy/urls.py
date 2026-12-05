"""
URL configuration for umaboy project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

# Django imports
from django.conf import settings
from django.urls import re_path
from django.views.static import serve
from django.contrib import admin
from django.urls import include, path

urlpatterns = (
    [
        path("admin/", admin.site.urls),
        path("v1/user/", include("user.urls")),
        path("v1/admin_portal/", include("user.admin_urls")),
        path("v1/design/", include("design.urls")),
        path("v1/mes_portal/", include("mes_portal.urls")),
        path("v1/material/", include("material.urls")),
    ]
    + [
        # Served by Django whatever DEBUG is (static() would silently stop when DEBUG=False,
        # and the app has always relied on these URLs).
        re_path(
            rf"^{settings.MEDIA_URL.lstrip('/')}(?P<path>.*)$",
            serve,
            {"document_root": settings.MEDIA_ROOT},
        ),
        re_path(
            rf"^{settings.NESTING_MEDIA_URL.lstrip('/')}(?P<path>.*)$",
            serve,
            {"document_root": settings.NESTING_MEDIA_ROOT},
        ),
    ]
)
