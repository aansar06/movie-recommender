from fastapi.testclient import TestClient

from app.core.settings import Settings
from app.main import create_app


def make_client() -> TestClient:
    return TestClient(create_app(Settings(environment="test")))


def test_health_returns_ok() -> None:
    response = make_client().get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_is_only_served_under_the_versioned_prefix() -> None:
    response = make_client().get("/health")

    assert response.status_code == 404
