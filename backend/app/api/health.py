import asyncio

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import __version__
from app.core.build import commit
from app.core.db import get_sessionmaker
from app.services.doctor import known_migrations, migration_state

router = APIRouter(tags=["health"])

# ClusterForge and load balancers give up after about 4 seconds; the answer comes before that.
READY_TIMEOUT = 3.0
_running: set[asyncio.Task] = set()


@router.get("/health", summary="Liveness")
async def health(request: Request) -> dict:
    """``proto`` is het schema zoals Vault-X het ziet (uvicorn neemt het over uit X-Forwarded-Proto
    van de nginx op de node). ``doctor`` legt het naast VAULTX_PUBLIC_URL (controle proxy)."""
    return {"status": "ok", "service": "vaultx", "version": __version__, "proto": request.url.scheme}


async def _database() -> tuple[bool, set[str]]:
    """(writable, current migrations). Raises when the database is unreachable."""
    async with get_sessionmaker()() as db:
        writable = await db.scalar(text("SHOW transaction_read_only")) != "on"
        try:
            rows = (await db.execute(text("SELECT version_num FROM alembic_version"))).all()
        except Exception:
            await db.rollback()
            return writable, set()
        return writable, {r[0] for r in rows}


@router.get("/health/ready", summary="Readiness: database reachable, writable and schema up to date")
async def ready() -> JSONResponse:
    """503 als de database onbereikbaar is, enkel leesbaar is (een replica, of een server die geen primaire
    meer is) of nog niet op de migratie van deze code staat. Een database die al nieuwer is (andere node al
    bijgewerkt, rollende update) blijft 200: deze node werkt dan nog met de oude code."""
    loop = asyncio.get_running_loop()
    # A check that still waits for a silent server is shared, so the checks do not use up the connections.
    # Never cancelled here: cancelling a query waits for the server too.
    task = next((t for t in _running if not t.done() and t.get_loop() is loop), None)
    if task is None:
        task = asyncio.create_task(_database(), name="health-ready")
        _running.add(task)
        task.add_done_callback(_finished)
    done, _pending = await asyncio.wait({task}, timeout=READY_TIMEOUT)
    if not done or task.cancelled() or task.exception() is not None:
        return JSONResponse({"status": "unavailable", "database": "down"}, status_code=503)
    writable, current = task.result()
    state = migration_state(current)
    body = {"status": "ok", "database": "up", "migrations": state, "version": __version__}
    if sha := commit():
        body["commit"] = sha
    if state in ("behind", "none"):
        heads, _ = known_migrations()
        body |= {"status": "unavailable", "schema": sorted(current), "expected": sorted(heads)}
    if not writable:
        body |= {"status": "unavailable", "writable": False}
    return JSONResponse(body, status_code=200 if body["status"] == "ok" else 503)


def _finished(task: asyncio.Task) -> None:
    _running.discard(task)
    if not task.cancelled():
        task.exception()  # read, so asyncio does not log it as never retrieved
