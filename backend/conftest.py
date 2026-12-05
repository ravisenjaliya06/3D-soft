import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> None:
    """
    Login/OTP endpoints are rate-limited (counts live in the cache).
    Tests log in many times, so start every test with a clean count.
    """
    cache.clear()
    yield
    cache.clear()
