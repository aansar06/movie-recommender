import pytest

from app.main import create_app
from tests.conftest import UNREACHABLE_DATABASE_URL, api_client, make_settings

pytestmark = pytest.mark.anyio


async def test_health_returns_503_in_error_shape_when_database_is_unreachable() -> None:
    app = create_app(make_settings(database_url=UNREACHABLE_DATABASE_URL))

    async with api_client(app) as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 503
    assert response.json() == {
        "code": "database_unavailable",
        "message": "Database unreachable.",
    }


async def test_health_is_only_served_under_the_versioned_prefix() -> None:
    async with api_client() as client:
        response = await client.get("/health")

    assert response.status_code == 404
