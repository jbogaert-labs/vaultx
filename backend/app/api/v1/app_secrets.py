"""App secrets (plugin app-geheimen): secrets per app and environment for servers, containers and scripts.

``router``: the owner in the web interface. ``machine_router``: a machine with its login key, read-only.
Names and values of secrets are encrypted by the browser; see docs/app-geheimen.md.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query, Request, Response, status
from fastapi.responses import JSONResponse

from app.api.deps import CurrentPrincipal, DbSession, MetaDep, SettingsDep
from app.schemas.app_secrets import (
    AppIn,
    AppOut,
    EnvironmentDetail,
    EnvironmentIn,
    EnvironmentOut,
    MachineCreate,
    MachineOut,
    MachineUpdate,
    OverviewOut,
    ReadOut,
    RenameIn,
    SecretRename,
    SecretsCreate,
    VersionIn,
)
from app.services.app_secrets import AppSecretsService, MachineReader

router = APIRouter(prefix="/me/app-secrets", tags=["app-secrets"])
machine_router = APIRouter(prefix="/app-secrets", tags=["app-secrets"])


def _done() -> Response:
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("", response_model=OverviewOut, summary="My apps and their environments")
async def overview(p: CurrentPrincipal, db: DbSession, settings: SettingsDep) -> OverviewOut:
    return OverviewOut(apps=await AppSecretsService(db, settings).overview(p))


@router.post("/apps", response_model=AppOut, status_code=status.HTTP_201_CREATED, summary="Create an app")
async def create_app(body: AppIn, p: CurrentPrincipal, db: DbSession, settings: SettingsDep) -> AppOut:
    return await AppSecretsService(db, settings).create_app(p, body.name)


@router.patch("/apps/{app_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Rename an app")
async def rename_app(
    app_id: UUID, body: RenameIn, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).rename_app(p, app_id, body.name)
    return _done()


@router.delete(
    "/apps/{app_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an app with its environments, secrets and machines",
)
async def delete_app(app_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep) -> Response:
    await AppSecretsService(db, settings).delete_app(p, app_id)
    return _done()


@router.post(
    "/apps/{app_id}/environments",
    response_model=EnvironmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create an environment (with its key, encrypted with the vault key)",
)
async def create_environment(
    app_id: UUID, body: EnvironmentIn, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> EnvironmentOut:
    return await AppSecretsService(db, settings).create_env(p, app_id, body.name, body.key_enc)


@router.get(
    "/environments/{env_id}",
    response_model=EnvironmentDetail,
    summary="An environment with its secrets (encrypted) and machines",
)
async def environment(
    env_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> EnvironmentDetail:
    return await AppSecretsService(db, settings).detail(p, env_id)


@router.patch(
    "/environments/{env_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Rename an environment"
)
async def rename_environment(
    env_id: UUID, body: RenameIn, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).rename_env(p, env_id, body.name)
    return _done()


@router.delete(
    "/environments/{env_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an environment with its secrets and machines",
)
async def delete_environment(
    env_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).delete_env(p, env_id)
    return _done()


@router.post(
    "/environments/{env_id}/secrets",
    status_code=status.HTTP_201_CREATED,
    summary="Add secrets (one, or an imported .env)",
    responses={409: {"description": "A name that already exists, or the machines changed in the meantime"}},
)
async def create_secrets(
    env_id: UUID, body: SecretsCreate, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> JSONResponse:
    created = await AppSecretsService(db, settings).create_secrets(p, env_id, body)
    return JSONResponse(status_code=status.HTTP_201_CREATED, content={"created": created})


@router.post(
    "/secrets/{secret_id}/versions",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Replace the value; the old one stays next to it until it is removed",
)
async def replace_secret(
    secret_id: UUID, body: VersionIn, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).replace(p, secret_id, body)
    return _done()


@router.post(
    "/secrets/{secret_id}/finish",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove the old value of a replaced secret",
)
async def finish_secret(
    secret_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).finish(p, secret_id)
    return _done()


@router.patch("/secrets/{secret_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Rename a secret")
async def rename_secret(
    secret_id: UUID, body: SecretRename, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).rename_secret(p, secret_id, body)
    return _done()


@router.delete("/secrets/{secret_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a secret")
async def delete_secret(
    secret_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).delete_secret(p, secret_id)
    return _done()


@router.post(
    "/environments/{env_id}/machines",
    response_model=MachineOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a machine; its token only exists in the browser that made it",
)
async def create_machine(
    env_id: UUID, body: MachineCreate, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> MachineOut:
    return await AppSecretsService(db, settings).create_machine(p, env_id, body)


@router.patch(
    "/machines/{machine_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Rename or renew a machine, or change its networks or its secrets",
)
async def update_machine(
    machine_id: UUID, body: MachineUpdate, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).update_machine(p, machine_id, body)
    return _done()


@router.post(
    "/machines/{machine_id}/revoke",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke the token of a machine, at once",
)
async def revoke_machine(
    machine_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).revoke_machine(p, machine_id)
    return _done()


@router.post(
    "/machines/{machine_id}/confirm-ip",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="The new IP address of this machine is known",
)
async def confirm_machine_ip(
    machine_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).confirm_ip(p, machine_id)
    return _done()


@router.delete(
    "/machines/{machine_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a machine and its list of reads",
)
async def delete_machine(
    machine_id: UUID, p: CurrentPrincipal, db: DbSession, settings: SettingsDep
) -> Response:
    await AppSecretsService(db, settings).delete_machine(p, machine_id)
    return _done()


@router.get(
    "/environments/{env_id}/reads",
    response_model=list[ReadOut],
    summary="Which machine read what and when (newest first)",
)
async def reads(
    env_id: UUID,
    p: CurrentPrincipal,
    db: DbSession,
    settings: SettingsDep,
    machine_id: UUID | None = None,
    limit: int = Query(100, ge=1, le=200),
) -> list[ReadOut]:
    rows = await AppSecretsService(db, settings).reads(p, env_id, machine_id, limit)
    return [ReadOut.model_validate(r) for r in rows]


@machine_router.get(
    "/pull",
    summary="A machine fetches its secrets (encrypted) with its login key",
    responses={
        401: {"description": "machine_token_invalid, machine_token_revoked or machine_token_expired"},
        403: {"description": "machine_ip_not_allowed"},
    },
)
async def pull(request: Request, db: DbSession, settings: SettingsDep, meta: MetaDep) -> JSONResponse:
    data = await MachineReader(db, settings).pull(request.headers.get("authorization", ""), meta)
    return JSONResponse(content=data, headers={"Cache-Control": "no-store"})
