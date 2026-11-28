import logging

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import health as health_repository

logger = logging.getLogger(__name__)


async def database_is_reachable(session: AsyncSession) -> bool:
    try:
        await health_repository.ping(session)
    # OSError covers refused connections and timeouts that happen while
    # connecting, before SQLAlchemy has a connection to wrap the error in.
    except (SQLAlchemyError, OSError):
        logger.warning("Health check: database unreachable", exc_info=True)
        return False
    return True
