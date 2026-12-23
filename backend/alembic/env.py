import asyncio
import os
import time
from logging.config import fileConfig

from sqlalchemy import pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context
from app.models import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Migraties hebben enkel de database nodig, niet de volledige app-configuratie.
database_url = os.environ.get("VAULTX_DATABASE_URL") or config.get_main_option("sqlalchemy.url")
if not database_url:
    raise RuntimeError("Zet VAULTX_DATABASE_URL om migraties uit te voeren.")
config.set_main_option("sqlalchemy.url", database_url)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


# Vaste sleutel: bij meerdere nodes die tegelijk starten migreert er maar één.
MIGRATION_LOCK_KEY = 0x7661756C7478  # "vaultx"


# A migration that waits for a table (the nightly dump, a long query) makes every later query on that table
# wait behind it, on the other nodes too. So it gives up quickly, lets the others pass and tries again.
LOCK_TIMEOUT = os.environ.get("VAULTX_MIGRATION_LOCK_TIMEOUT", "5s")
RETRY_SECONDS = (2, 5, 10, 15, 20, 30, 30, 30, 30, 30, 30, 30)
LOCK_NOT_AVAILABLE = "55P03"


def do_run_migrations(connection: Connection) -> None:
    # A lock of the session, not of the transaction: it stays while an attempt is rolled back and during an
    # autocommit_block (CREATE INDEX CONCURRENTLY). It ends with the connection. Waiting for it blocks nobody,
    # so it comes before the time limit.
    connection.execute(text("SELECT pg_advisory_lock(:k)"), {"k": MIGRATION_LOCK_KEY})
    connection.commit()
    for wait in (*RETRY_SECONDS, None):
        try:
            context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
            with context.begin_transaction():
                connection.execute(text("SELECT set_config('lock_timeout', :t, false)"), {"t": LOCK_TIMEOUT})
                context.run_migrations()
            return
        except DBAPIError as exc:
            connection.rollback()
            if wait is None or getattr(exc.orig, "sqlstate", None) != LOCK_NOT_AVAILABLE:
                raise
            print(f"Migration: a table is in use, trying again in {wait} s", flush=True)
            time.sleep(wait)


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_async_migrations())
