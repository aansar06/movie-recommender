"""Database side of the demo account (plan Section 21, A56): clicks take turns,
and the email-change lock is set and cleared.

Two connections are used on purpose. The turn is a transaction-level advisory
lock, held by an open transaction for the whole click, so it is shared by every
API instance and is released even if the instance dies mid-click. The lock
functions run in their own short transactions, because Supabase Auth reads
`auth.users` on its own connection and only sees committed changes.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncEngine

# Any fixed number works; it only has to differ from other advisory locks this
# database uses (none yet).
DEMO_TURN_LOCK_KEY = 5_642_001
# Postgres' "lock_not_available": the wait hit lock_timeout.
LOCK_NOT_AVAILABLE = "55P03"


class DemoTurnBusyError(Exception):
    """Another click held the turn for longer than the wait allows."""


class DemoDatabaseUnavailableError(Exception):
    """The database could not be reached or failed."""


class PostgresDemoLock:
    def __init__(self, engine: AsyncEngine, wait_seconds: float) -> None:
        self._engine = engine
        self._wait_ms = max(1, round(wait_seconds * 1000))

    @asynccontextmanager
    async def turn(self) -> AsyncIterator[None]:
        """Hold the demo turn until the block ends; one click at a time."""
        try:
            async with self._engine.connect() as connection, connection.begin():
                # Local to this transaction, so the pooled connection keeps its
                # normal setting afterwards.
                await connection.execute(
                    text("select set_config('lock_timeout', :wait, true)"),
                    {"wait": f"{self._wait_ms}ms"},
                )
                try:
                    await connection.execute(
                        text("select pg_advisory_xact_lock(:key)"), {"key": DEMO_TURN_LOCK_KEY}
                    )
                except DBAPIError as exc:
                    if getattr(exc.orig, "sqlstate", None) == LOCK_NOT_AVAILABLE:
                        raise DemoTurnBusyError from None
                    raise
                # Ending the transaction, by commit or by error, frees the lock.
                yield
        except (SQLAlchemyError, OSError) as exc:
            raise DemoDatabaseUnavailableError(type(exc).__name__) from exc

    async def lock(self, user_id: UUID) -> None:
        await self._call("select private.lock_demo_account(:id)", user_id)

    async def unlock(self, user_id: UUID) -> None:
        await self._call("select private.unlock_demo_account(:id)", user_id)

    async def _call(self, statement: str, user_id: UUID) -> None:
        try:
            async with self._engine.begin() as connection:
                await connection.execute(text(statement), {"id": user_id})
        except (SQLAlchemyError, OSError) as exc:
            raise DemoDatabaseUnavailableError(type(exc).__name__) from exc
