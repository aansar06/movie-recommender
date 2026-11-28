"""Integration tests against the local Supabase database (`supabase start` first).

They run against a real Postgres rather than mocks, because mocks would hide the
queries that matter most (plan Section 15).
"""

import pytest
from sqlalchemy import text

from app.db.session import create_engine
from tests.conftest import api_client, make_settings

pytestmark = [pytest.mark.anyio, pytest.mark.integration]


async def test_health_returns_ok_when_database_is_reachable() -> None:
    async with api_client() as client:
        response = await client.get("/api/v1/health")

    assert response.status_code == 200, response.text
    assert response.json() == {"status": "ok"}


async def test_pgvector_is_installed_and_computes_cosine_distance() -> None:
    engine = create_engine(make_settings())
    try:
        async with engine.connect() as connection:
            schema = await connection.scalar(
                text(
                    "select extnamespace::regnamespace::text"
                    " from pg_extension where extname = 'vector'"
                )
            )
            # Identical direction -> distance 0; opposite -> 2.
            same = await connection.scalar(
                text("select '[1,2,3]'::extensions.vector <=> '[2,4,6]'::extensions.vector")
            )
            opposite = await connection.scalar(
                text("select '[1,0]'::extensions.vector <=> '[-1,0]'::extensions.vector")
            )
    finally:
        await engine.dispose()

    assert schema == "extensions"
    assert same == pytest.approx(0.0)
    assert opposite == pytest.approx(2.0)
