"""Repository functions used by the health check."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def ping(session: AsyncSession) -> None:
    """Run the cheapest possible query; raises if the database is unreachable."""
    await session.execute(text("select 1"))
