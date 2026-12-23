"""Database-engine en sessiebeheer (SQLAlchemy 2, async, psycopg 3)."""

from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import MetaData, event
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings

# Vaste naamgeving voor constraints zodat Alembic-migraties voorspelbaar blijven.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# A database server that disappears without an answer (power, network) gives no error by itself: without these
# limits every request keeps waiting. The same names in VAULTX_DATABASE_URL (?connect_timeout=10) win.
CONNECT_ARGS: dict[str, Any] = {
    "connect_timeout": 5,
    "tcp_user_timeout": 8000,  # milliseconds without an answer to what was sent
    "keepalives": 1,
    "keepalives_idle": 30,
    "keepalives_interval": 5,
    "keepalives_count": 3,
}
# Limits of the server itself, for a query or transaction that got stuck. Wide on purpose: the check of the
# audit chain and a snapshot read whole tables.
SESSION_LIMITS = {"statement_timeout": "15min", "idle_in_transaction_session_timeout": "15min"}


def connect_args(database_url: str) -> dict[str, Any]:
    given = make_url(database_url).query
    return {k: v for k, v in CONNECT_ARGS.items() if k not in given}


def _session_limits(dbapi_connection: Any, _record: Any) -> None:
    cursor = dbapi_connection.cursor()
    for name, value in SESSION_LIMITS.items():
        cursor.execute(f"SET {name} = '{value}'")
    cursor.close()
    dbapi_connection.commit()


_engine: AsyncEngine | None = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine:
    global _engine, _sessionmaker
    if _engine is None:
        settings = get_settings()
        _engine = create_async_engine(
            settings.database_url,
            pool_size=settings.database_pool_size,
            pool_pre_ping=True,
            connect_args=connect_args(settings.database_url),
            echo=settings.database_echo,
            # Een databasefout komt met traceback in het journaal van de node. Zonder dit staan
            # daar ook de waarden van de query bij (e-mailadressen, adressen en tekst van links,
            # IP-adressen). Enkel met database_echo (debuggen) blijven ze zichtbaar.
            hide_parameters=not settings.database_echo,
        )
        event.listen(_engine.sync_engine, "connect", _session_limits)
        _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine


def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    get_engine()
    assert _sessionmaker is not None
    return _sessionmaker


async def dispose_engine() -> None:
    global _engine, _sessionmaker
    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _sessionmaker = None


async def release(db: AsyncSession) -> None:
    """Call this before a request to another server, once everything is read: the connection goes back to the
    pool. Otherwise a slow server keeps connections of this node in use (there are twenty), and then the
    vault waits too. What was read stays usable; the next query simply starts a new transaction. Not while
    holding a lock that must last until after the request."""
    await db.commit()


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI-dependency: één databasesessie per request.

    Services bepalen zelf de transactiegrens en committen expliciet, samen met
    de bijhorende auditregel. Wat niet gecommit is, wordt bij afsluiten teruggedraaid.
    """
    async with get_sessionmaker()() as session:
        yield session
