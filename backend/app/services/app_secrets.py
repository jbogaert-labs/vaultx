"""App secrets (plugin app-geheimen): secrets per app and environment, read by machines with their own token.

The browser of the owner encrypts everything a secret says; this service stores the ciphertexts, keeps the
rules (who may read what, expiry, networks, the current and the previous value) and records who read what.
It never sees a name, a value or a token: docs/app-geheimen.md has the keys and the threat model.

Two sides:

- :class:`AppSecretsService`: the owner in the web interface (a session).
- :class:`MachineReader`: a machine with its login key (``Authorization: Bearer vxma_...``), read-only.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import ipaddress
import json
import re
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.context import RequestMeta
from app.core.errors import ConflictError, InvalidOperationError, NotFoundError, VaultXError
from app.core.i18n import N_, _
from app.core.network import network_of
from app.core.security import hash_token
from app.models import (
    AppSecret,
    AppSecretApp,
    AppSecretEnvironment,
    AppSecretGrant,
    AppSecretMachine,
    AppSecretMachineKey,
    AppSecretRead,
    AppSecretVersion,
    User,
    VaultAccount,
)
from app.schemas.app_secrets import (
    MAX_APPS,
    MAX_ENVS_PER_APP,
    MAX_MACHINES_PER_ENV,
    MAX_SECRETS_PER_ENV,
    AppOut,
    EnvironmentDetail,
    EnvironmentOut,
    MachineCreate,
    MachineOut,
    MachineUpdate,
    SecretOut,
    SecretRename,
    SecretsCreate,
    VersionIn,
    VersionKeyIn,
    VersionOut,
)
from app.services import ntfy
from app.services.audit import AuditService
from app.services.principal import Actor, Principal

PLUGIN = "app-geheimen"
PAGE = "/app-geheimen"
# The token a person sees once (vxm_<machine>_<secret>) and the login key the CLI derives from it and sends
# (vxma_<machine>_<login key>). A machine id is the 16 bytes of its UUID, base64url.
TOKEN_PREFIX = "vxm_"
LOGIN_PREFIX = "vxma_"
LOGIN_KEY = re.compile(r"^vxma_([A-Za-z0-9_-]{22})_([A-Za-z0-9_-]{43})$")
CURRENT, PREVIOUS = "current", "previous"
READS_KEPT = timedelta(days=90)
MAX_KNOWN_IPS = 50
MAX_READS_PAGE = 200

# Why a machine is refused. These codes are the contract with the CLI: only on these does it not fall back
# on its copy (obsidian-plugin/src/secrets/client.ts).
INVALID = "machine_token_invalid"
REVOKED = "machine_token_revoked"
EXPIRED = "machine_token_expired"
IP_DENIED = "machine_ip_not_allowed"
REFUSALS = {
    INVALID: (401, N_("Unknown machine token")),
    REVOKED: (401, N_("This machine token was revoked")),
    EXPIRED: (401, N_("This machine token has expired; renew it in Vault-X under App secrets")),
    IP_DENIED: (403, N_("This machine token cannot be used from this IP address")),
}
# The outcome in the list of reads, per refusal.
OUTCOMES = {REVOKED: "revoked", EXPIRED: "expired", IP_DENIED: "ip"}


class MachineRefusedError(VaultXError):
    """Vault-X itself refuses this machine: final for the CLI (no copy), unlike an outage."""

    def __init__(self, code: str) -> None:
        status, message = REFUSALS[code]
        super().__init__(message)
        self.status_code = status
        self.code = code


class MachinesChangedError(ConflictError):
    """The set of machines (or of versions) the browser encrypted for is no longer the current one."""

    code = "app_secrets_changed"

    def __init__(self) -> None:
        super().__init__(
            _("This environment was changed elsewhere in the meantime. Reload the page and try again.")
        )


def machine_status(m: AppSecretMachine, now: datetime) -> str:
    if m.revoked_at is not None:
        return "revoked"
    return "expired" if m.expires_at <= now else "active"


def _now() -> datetime:
    return datetime.now(UTC)


class AppSecretsService:
    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.audit = AuditService(db)

    # ------------------------------------------------------------------ helpers

    async def _account(self, p: Principal) -> VaultAccount:
        if not self.settings.vault_enabled:
            raise NotFoundError(_("The vault is switched off on this server"))
        account = await self.db.get(VaultAccount, p.user.id)
        if account is None:
            raise NotFoundError(_("Activate your vault first on the My vault page"))
        return account

    async def _app(self, p: Principal, app_id: UUID, *, lock: bool = False) -> AppSecretApp:
        stmt = select(AppSecretApp).where(AppSecretApp.id == app_id, AppSecretApp.user_id == p.user.id)
        if lock:
            stmt = stmt.with_for_update()
        app = await self.db.scalar(stmt)
        if app is None:
            raise NotFoundError(_("App not found"))
        return app

    async def _env(self, p: Principal, env_id: UUID, *, lock: bool = False) -> AppSecretEnvironment:
        """The environment of this user. With ``lock``: every change to its secrets and machines waits for
        the previous one, so the browser's list of machines to encrypt for is checked against a fixed set."""
        stmt = select(AppSecretEnvironment).where(
            AppSecretEnvironment.id == env_id, AppSecretEnvironment.user_id == p.user.id
        )
        if lock:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        env = await self.db.scalar(stmt)
        if env is None:
            raise NotFoundError(_("Environment not found"))
        return env

    async def _secret(self, p: Principal, secret_id: UUID) -> tuple[AppSecret, AppSecretEnvironment]:
        env_id = await self.db.scalar(
            select(AppSecret.env_id)
            .join(AppSecretEnvironment, AppSecretEnvironment.id == AppSecret.env_id)
            .where(AppSecret.id == secret_id, AppSecretEnvironment.user_id == p.user.id)
        )
        if env_id is None:
            raise NotFoundError(_("Secret not found"))
        env = await self._env(p, env_id, lock=True)
        secret = await self.db.get(AppSecret, secret_id, populate_existing=True)
        if secret is None:
            raise NotFoundError(_("Secret not found"))
        return secret, env

    async def _machine(self, p: Principal, machine_id: UUID) -> tuple[AppSecretMachine, AppSecretEnvironment]:
        env_id = await self.db.scalar(
            select(AppSecretMachine.env_id)
            .join(AppSecretEnvironment, AppSecretEnvironment.id == AppSecretMachine.env_id)
            .where(AppSecretMachine.id == machine_id, AppSecretEnvironment.user_id == p.user.id)
        )
        if env_id is None:
            raise NotFoundError(_("Machine not found"))
        env = await self._env(p, env_id, lock=True)
        machine = await self.db.scalar(
            select(AppSecretMachine)
            .where(AppSecretMachine.id == machine_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if machine is None:
            raise NotFoundError(_("Machine not found"))
        return machine, env

    async def _names(self, env: AppSecretEnvironment) -> dict[str, str]:
        app = await self.db.get(AppSecretApp, env.app_id)
        return {"app": app.name if app else "", "environment": env.name}

    async def _audit_change(
        self, p: Principal, action: str, target_type: str, target_id: UUID | None, **details: Any
    ) -> None:
        await self.audit.record(
            f"app_secrets.{action}", p.actor, target_type=target_type, target_id=target_id, details=details
        )

    async def _flush(self, message: str) -> None:
        try:
            await self.db.flush()
        except IntegrityError as exc:
            await self.db.rollback()
            raise ConflictError(message) from exc

    async def _readers(self, env_id: UUID, secret_ids: list[UUID]) -> dict[UUID, set[UUID]]:
        """Per secret: the machines that may read it and are not revoked (an expired one can be renewed)."""
        machines = (
            await self.db.execute(
                select(AppSecretMachine.id, AppSecretMachine.all_secrets).where(
                    AppSecretMachine.env_id == env_id, AppSecretMachine.revoked_at.is_(None)
                )
            )
        ).all()
        everything = {mid for mid, all_secrets in machines if all_secrets}
        chosen = {mid for mid, all_secrets in machines if not all_secrets}
        out = {sid: set(everything) for sid in secret_ids}
        if chosen and secret_ids:
            rows = await self.db.execute(
                select(AppSecretGrant.secret_id, AppSecretGrant.machine_id).where(
                    AppSecretGrant.secret_id.in_(secret_ids), AppSecretGrant.machine_id.in_(chosen)
                )
            )
            for sid, mid in rows:
                out[sid].add(mid)
        return out

    async def _add_version(self, secret_id: UUID, number: int, data: VersionIn, readers: set[UUID]) -> None:
        if {k.machine_id for k in data.machine_keys} != readers or len(data.machine_keys) != len(readers):
            raise MachinesChangedError()
        self.db.add(
            AppSecretVersion(
                id=data.id,
                secret_id=secret_id,
                version=number,
                state=CURRENT,
                key_enc=data.key_enc,
                value_enc=data.value_enc,
                created_at=_now(),
            )
        )
        # The version first: its keys point to it.
        await self._flush(_("A version with that id already exists"))
        for k in data.machine_keys:
            self.db.add(
                AppSecretMachineKey(machine_id=k.machine_id, version_id=data.id, key_wrapped=k.key_wrapped)
            )

    # ------------------------------------------------------------------ apps and environments

    async def overview(self, p: Principal) -> list[AppOut]:
        account = await self._account(p)
        apps = list(
            await self.db.scalars(
                select(AppSecretApp)
                .where(AppSecretApp.user_id == account.user_id)
                .order_by(func.lower(AppSecretApp.name), AppSecretApp.id)
            )
        )
        envs = list(
            await self.db.scalars(
                select(AppSecretEnvironment)
                .where(AppSecretEnvironment.user_id == account.user_id)
                .order_by(func.lower(AppSecretEnvironment.name), AppSecretEnvironment.id)
            )
        )
        counts = await self._counts([e.id for e in envs])
        by_app: dict[UUID, list[EnvironmentOut]] = {}
        for e in envs:
            by_app.setdefault(e.app_id, []).append(self._env_out(e, counts.get(e.id, {})))
        return [
            AppOut(id=a.id, name=a.name, created_at=a.created_at, environments=by_app.get(a.id, []))
            for a in apps
        ]

    async def _counts(self, env_ids: list[UUID]) -> dict[UUID, dict[str, int]]:
        out: dict[UUID, dict[str, int]] = {}
        if not env_ids:
            return out
        for env_id, n in await self.db.execute(
            select(AppSecret.env_id, func.count())
            .where(AppSecret.env_id.in_(env_ids))
            .group_by(AppSecret.env_id)
        ):
            out.setdefault(env_id, {})["secrets"] = n
        for env_id, n, new_ips in await self.db.execute(
            select(
                AppSecretMachine.env_id,
                func.count(),
                func.count(AppSecretMachine.new_ip),
            )
            .where(AppSecretMachine.env_id.in_(env_ids), AppSecretMachine.revoked_at.is_(None))
            .group_by(AppSecretMachine.env_id)
        ):
            out.setdefault(env_id, {}).update(machines=n, new_ips=new_ips)
        for env_id, n in await self.db.execute(
            select(AppSecret.env_id, func.count())
            .join(AppSecretVersion, AppSecretVersion.secret_id == AppSecret.id)
            .where(AppSecret.env_id.in_(env_ids), AppSecretVersion.state == PREVIOUS)
            .group_by(AppSecret.env_id)
        ):
            out.setdefault(env_id, {})["replacing"] = n
        return out

    @staticmethod
    def _env_out(e: AppSecretEnvironment, counts: dict[str, int]) -> EnvironmentOut:
        return EnvironmentOut(
            id=e.id,
            app_id=e.app_id,
            name=e.name,
            key_enc=e.key_enc,
            revision=e.revision,
            created_at=e.created_at,
            secrets=counts.get("secrets", 0),
            machines=counts.get("machines", 0),
            new_ips=counts.get("new_ips", 0),
            replacing=counts.get("replacing", 0),
        )

    async def create_app(self, p: Principal, name: str) -> AppOut:
        account = await self._account(p)
        count = await self.db.scalar(
            select(func.count()).select_from(AppSecretApp).where(AppSecretApp.user_id == account.user_id)
        )
        if (count or 0) >= MAX_APPS:
            raise InvalidOperationError(_("You already have {count} apps; delete one first", count=MAX_APPS))
        app = AppSecretApp(user_id=account.user_id, name=name, created_at=_now())
        self.db.add(app)
        await self._flush(_("You already have an app with that name"))
        await self._audit_change(p, "app.create", "app_secret_app", app.id, name=name)
        await self.db.commit()
        return AppOut(id=app.id, name=app.name, created_at=app.created_at, environments=[])

    async def rename_app(self, p: Principal, app_id: UUID, name: str) -> None:
        await self._account(p)
        app = await self._app(p, app_id, lock=True)
        if app.name == name:
            return
        old, app.name = app.name, name
        await self._flush(_("You already have an app with that name"))
        await self._audit_change(p, "app.rename", "app_secret_app", app.id, name=name, old=old)
        await self.db.commit()

    async def delete_app(self, p: Principal, app_id: UUID) -> None:
        await self._account(p)
        app = await self._app(p, app_id, lock=True)
        envs = await self.db.scalar(
            select(func.count())
            .select_from(AppSecretEnvironment)
            .where(AppSecretEnvironment.app_id == app.id)
        )
        await self.db.delete(app)
        await self._audit_change(
            p, "app.delete", "app_secret_app", app.id, name=app.name, environments=envs or 0
        )
        await self.db.commit()

    async def create_env(self, p: Principal, app_id: UUID, name: str, key_enc: str) -> EnvironmentOut:
        account = await self._account(p)
        app = await self._app(p, app_id, lock=True)
        count = await self.db.scalar(
            select(func.count())
            .select_from(AppSecretEnvironment)
            .where(AppSecretEnvironment.app_id == app.id)
        )
        if (count or 0) >= MAX_ENVS_PER_APP:
            raise InvalidOperationError(_("An app has at most {count} environments", count=MAX_ENVS_PER_APP))
        env = AppSecretEnvironment(
            app_id=app.id, user_id=account.user_id, name=name, key_enc=key_enc, revision=1, created_at=_now()
        )
        self.db.add(env)
        await self._flush(_("This app already has an environment with that name"))
        await self._audit_change(p, "env.create", "app_secret_env", env.id, app=app.name, environment=name)
        await self.db.commit()
        return self._env_out(env, {})

    async def rename_env(self, p: Principal, env_id: UUID, name: str) -> None:
        await self._account(p)
        env = await self._env(p, env_id, lock=True)
        if env.name == name:
            return
        names = await self._names(env)
        env.name = name
        await self._flush(_("This app already has an environment with that name"))
        await self._audit_change(
            p,
            "env.rename",
            "app_secret_env",
            env.id,
            app=names["app"],
            environment=name,
            old=names["environment"],
        )
        await self.db.commit()

    async def delete_env(self, p: Principal, env_id: UUID) -> None:
        await self._account(p)
        env = await self._env(p, env_id, lock=True)
        names = await self._names(env)
        counts = (await self._counts([env.id])).get(env.id, {})
        await self.db.delete(env)
        await self._audit_change(
            p,
            "env.delete",
            "app_secret_env",
            env.id,
            **names,
            secrets=counts.get("secrets", 0),
            machines=counts.get("machines", 0),
        )
        await self.db.commit()

    async def detail(self, p: Principal, env_id: UUID) -> EnvironmentDetail:
        await self._account(p)
        env = await self._env(p, env_id)
        names = await self._names(env)
        secrets = list(
            await self.db.scalars(
                select(AppSecret)
                .where(AppSecret.env_id == env.id)
                .order_by(AppSecret.created_at, AppSecret.id)
            )
        )
        versions: dict[UUID, dict[str, AppSecretVersion]] = {}
        if secrets:
            for v in await self.db.scalars(
                select(AppSecretVersion).where(AppSecretVersion.secret_id.in_([s.id for s in secrets]))
            ):
                versions.setdefault(v.secret_id, {})[v.state] = v
        secret_list = [
            SecretOut(
                id=s.id,
                name_enc=s.name_enc,
                created_at=s.created_at,
                updated_at=s.updated_at,
                current=VersionOut.model_validate(versions[s.id][CURRENT]),
                previous=(
                    VersionOut.model_validate(versions[s.id][PREVIOUS])
                    if PREVIOUS in versions[s.id]
                    else None
                ),
            )
            for s in secrets
            if CURRENT in versions.get(s.id, {})
        ]
        machines = list(
            await self.db.scalars(
                select(AppSecretMachine)
                .where(AppSecretMachine.env_id == env.id)
                .order_by(AppSecretMachine.created_at, AppSecretMachine.id)
            )
        )
        grants: dict[UUID, list[UUID]] = {}
        if machines:
            for mid, sid in await self.db.execute(
                select(AppSecretGrant.machine_id, AppSecretGrant.secret_id).where(
                    AppSecretGrant.machine_id.in_([m.id for m in machines])
                )
            ):
                grants.setdefault(mid, []).append(sid)
        now = _now()
        machine_list = [self._machine_out(m, grants.get(m.id, []), now) for m in machines]
        base = self._env_out(
            env,
            {
                "secrets": len(secret_list),
                "machines": sum(1 for m in machines if m.revoked_at is None),
                "new_ips": sum(1 for m in machines if m.revoked_at is None and m.new_ip),
                "replacing": sum(1 for s in secret_list if s.previous is not None),
            },
        )
        return EnvironmentDetail(
            **base.model_dump(), app_name=names["app"], secret_list=secret_list, machine_list=machine_list
        )

    @staticmethod
    def _machine_out(m: AppSecretMachine, secret_ids: list[UUID], now: datetime) -> MachineOut:
        return MachineOut(
            id=m.id,
            name=m.name,
            status=machine_status(m, now),
            all_secrets=m.all_secrets,
            secret_ids=sorted(secret_ids, key=str),
            wrap_key_enc=m.wrap_key_enc,
            expires_at=m.expires_at,
            allowed_networks=list(m.allowed_networks or []),
            created_at=m.created_at,
            revoked_at=m.revoked_at,
            last_read_at=m.last_read_at,
            last_ip=m.last_ip,
            last_versions=dict(m.last_versions or {}),
            known_ips=list(m.known_ips or []),
            new_ip=m.new_ip,
            new_ip_at=m.new_ip_at,
        )

    # ------------------------------------------------------------------ secrets

    async def create_secrets(self, p: Principal, env_id: UUID, body: SecretsCreate) -> int:
        """New secrets (one, or a whole imported .env). Each comes with its value key for every machine that
        reads all secrets of the environment."""
        await self._account(p)
        env = await self._env(p, env_id, lock=True)
        ids = [s.id for s in body.secrets]
        if len(set(ids)) != len(ids) or len({s.name_hash for s in body.secrets}) != len(ids):
            raise InvalidOperationError(_("The same secret is in the list twice"))
        count = await self.db.scalar(
            select(func.count()).select_from(AppSecret).where(AppSecret.env_id == env.id)
        )
        if (count or 0) + len(ids) > MAX_SECRETS_PER_ENV:
            raise InvalidOperationError(
                _("An environment has at most {count} secrets", count=MAX_SECRETS_PER_ENV)
            )
        everything = {
            mid
            for mid, all_secrets in await self.db.execute(
                select(AppSecretMachine.id, AppSecretMachine.all_secrets).where(
                    AppSecretMachine.env_id == env.id, AppSecretMachine.revoked_at.is_(None)
                )
            )
            if all_secrets
        }
        now = _now()
        for s in body.secrets:
            self.db.add(
                AppSecret(
                    id=s.id,
                    env_id=env.id,
                    name_enc=s.name_enc,
                    name_hash=s.name_hash,
                    created_at=now,
                    updated_at=now,
                )
            )
        await self._flush(_("A secret with that name or id already exists in this environment"))
        for s in body.secrets:
            await self._add_version(s.id, 1, s.version, everything)
        await self.db.flush()
        env.revision += 1
        names = await self._names(env)
        if body.imported:
            await self._audit_change(p, "secret.import", "app_secret_env", env.id, **names, count=len(ids))
        else:
            await self.audit.record_many(
                "app_secrets.secret.create",
                p.actor,
                [(i, dict(names)) for i in ids],
                target_type="app_secret",
            )
        await self.db.commit()
        return len(ids)

    async def _versions(self, secret_id: UUID) -> dict[str, AppSecretVersion]:
        rows = await self.db.scalars(select(AppSecretVersion).where(AppSecretVersion.secret_id == secret_id))
        return {v.state: v for v in rows}

    async def replace(self, p: Principal, secret_id: UUID, data: VersionIn) -> None:
        """A new value. The value until now stays as *previous* until :meth:`finish`; an older previous one
        goes now."""
        await self._account(p)
        secret, env = await self._secret(p, secret_id)
        versions = await self._versions(secret.id)
        current = versions.get(CURRENT)
        if current is None:
            raise NotFoundError(_("Secret not found"))
        readers = (await self._readers(env.id, [secret.id]))[secret.id]
        if PREVIOUS in versions:
            await self.db.delete(versions[PREVIOUS])
            await self.db.flush()
        current.state = PREVIOUS
        await self.db.flush()
        await self._add_version(secret.id, current.version + 1, data, readers)
        await self.db.flush()
        secret.updated_at = _now()
        env.revision += 1
        await self._audit_change(
            p,
            "secret.replace",
            "app_secret",
            secret.id,
            **await self._names(env),
            version=current.version + 1,
            machines=len(readers),
        )
        await self.db.commit()

    async def finish(self, p: Principal, secret_id: UUID) -> None:
        """Remove the old value: replacing is done."""
        await self._account(p)
        secret, env = await self._secret(p, secret_id)
        versions = await self._versions(secret.id)
        previous = versions.get(PREVIOUS)
        if previous is None:
            return
        current = versions[CURRENT].version
        readers = (await self._readers(env.id, [secret.id]))[secret.id]
        behind = 0
        if readers:
            for last in await self.db.scalars(
                select(AppSecretMachine.last_versions).where(AppSecretMachine.id.in_(readers))
            ):
                if (last or {}).get(str(secret.id)) != current:
                    behind += 1
        await self.db.delete(previous)
        env.revision += 1
        await self._audit_change(
            p,
            "secret.finish",
            "app_secret",
            secret.id,
            **await self._names(env),
            version=current,
            machines_behind=behind,
        )
        await self.db.commit()

    async def rename_secret(self, p: Principal, secret_id: UUID, data: SecretRename) -> None:
        await self._account(p)
        secret, env = await self._secret(p, secret_id)
        versions = {v.id: v for v in (await self._versions(secret.id)).values()}
        if {v.version_id for v in data.values} != set(versions) or len(data.values) != len(versions):
            raise MachinesChangedError()
        secret.name_enc, secret.name_hash, secret.updated_at = data.name_enc, data.name_hash, _now()
        for v in data.values:
            versions[v.version_id].value_enc = v.value_enc
        await self._flush(_("A secret with that name already exists in this environment"))
        env.revision += 1
        await self._audit_change(p, "secret.rename", "app_secret", secret.id, **await self._names(env))
        await self.db.commit()

    async def delete_secret(self, p: Principal, secret_id: UUID) -> None:
        await self._account(p)
        secret, env = await self._secret(p, secret_id)
        await self.db.delete(secret)
        env.revision += 1
        await self._audit_change(p, "secret.delete", "app_secret", secret.id, **await self._names(env))
        await self.db.commit()

    # ------------------------------------------------------------------ machines

    async def _live_versions(self, env_id: UUID, all_secrets: bool, secret_ids: set[UUID]) -> set[UUID]:
        """The versions (current and previous) of the secrets a machine with this choice may read."""
        stmt = (
            select(AppSecretVersion.id)
            .join(AppSecret, AppSecret.id == AppSecretVersion.secret_id)
            .where(AppSecret.env_id == env_id)
        )
        if not all_secrets:
            if not secret_ids:
                return set()
            stmt = stmt.where(AppSecret.id.in_(secret_ids))
        return set(await self.db.scalars(stmt))

    async def _check_secret_ids(self, env_id: UUID, secret_ids: set[UUID]) -> None:
        if not secret_ids:
            return
        found = await self.db.scalar(
            select(func.count())
            .select_from(AppSecret)
            .where(AppSecret.env_id == env_id, AppSecret.id.in_(secret_ids))
        )
        if found != len(secret_ids):
            raise MachinesChangedError()

    async def create_machine(self, p: Principal, env_id: UUID, data: MachineCreate) -> MachineOut:
        await self._account(p)
        env = await self._env(p, env_id, lock=True)
        count = await self.db.scalar(
            select(func.count()).select_from(AppSecretMachine).where(AppSecretMachine.env_id == env.id)
        )
        if (count or 0) >= MAX_MACHINES_PER_ENV:
            raise InvalidOperationError(
                _(
                    "An environment has at most {count} machines; delete a revoked one first",
                    count=MAX_MACHINES_PER_ENV,
                )
            )
        secret_ids = set() if data.all_secrets else set(data.secret_ids)
        await self._check_secret_ids(env.id, secret_ids)
        needed = await self._live_versions(env.id, data.all_secrets, secret_ids)
        if {k.version_id for k in data.keys} != needed or len(data.keys) != len(needed):
            raise MachinesChangedError()
        now = _now()
        machine = AppSecretMachine(
            id=data.id,
            env_id=env.id,
            name=data.name,
            auth_hash=hash_token(data.auth_key),
            wrap_key_enc=data.wrap_key_enc,
            all_secrets=data.all_secrets,
            expires_at=now + timedelta(days=data.expires_in_days),
            allowed_networks=list(data.allowed_networks),
            created_at=now,
            last_versions={},
            known_ips=[],
        )
        self.db.add(machine)
        await self._flush(_("A machine with that id or token already exists"))
        for sid in secret_ids:
            self.db.add(AppSecretGrant(machine_id=machine.id, secret_id=sid))
        for k in data.keys:
            self.db.add(
                AppSecretMachineKey(machine_id=machine.id, version_id=k.version_id, key_wrapped=k.key_wrapped)
            )
        env.revision += 1
        await self._audit_change(
            p,
            "machine.create",
            "app_secret_machine",
            machine.id,
            **await self._names(env),
            machine=machine.name,
            secrets="all" if machine.all_secrets else len(secret_ids),
            expires_at=machine.expires_at.isoformat(),
            networks=len(machine.allowed_networks),
        )
        await self.db.commit()
        return self._machine_out(machine, list(secret_ids), now)

    async def _set_grants(
        self,
        machine: AppSecretMachine,
        all_secrets: bool,
        secret_ids: set[UUID],
        keys: list[VersionKeyIn],
    ) -> None:
        await self._check_secret_ids(machine.env_id, secret_ids)
        needed = await self._live_versions(machine.env_id, all_secrets, secret_ids)
        have = set(
            await self.db.scalars(
                select(AppSecretMachineKey.version_id).where(AppSecretMachineKey.machine_id == machine.id)
            )
        )
        given = {k.version_id for k in keys}
        if given != needed - have or len(keys) != len(given):
            raise MachinesChangedError()
        if have - needed:
            await self.db.execute(
                delete(AppSecretMachineKey).where(
                    AppSecretMachineKey.machine_id == machine.id,
                    AppSecretMachineKey.version_id.in_(have - needed),
                )
            )
        for k in keys:
            self.db.add(
                AppSecretMachineKey(machine_id=machine.id, version_id=k.version_id, key_wrapped=k.key_wrapped)
            )
        await self.db.execute(delete(AppSecretGrant).where(AppSecretGrant.machine_id == machine.id))
        for sid in secret_ids:
            self.db.add(AppSecretGrant(machine_id=machine.id, secret_id=sid))
        machine.all_secrets = all_secrets

    async def update_machine(self, p: Principal, machine_id: UUID, data: MachineUpdate) -> None:
        """Rename, renew, other networks or another choice of secrets. The token stays the same."""
        await self._account(p)
        machine, env = await self._machine(p, machine_id)
        if machine.revoked_at is not None:
            raise InvalidOperationError(_("This machine token was revoked; create a new machine"))
        changed: dict[str, Any] = {}
        if data.name is not None and data.name != machine.name:
            changed["old"] = machine.name
            machine.name = data.name
        if data.expires_in_days is not None:
            machine.expires_at = _now() + timedelta(days=data.expires_in_days)
            changed["expires_at"] = machine.expires_at.isoformat()
        if data.allowed_networks is not None and data.allowed_networks != list(
            machine.allowed_networks or []
        ):
            machine.allowed_networks = list(data.allowed_networks)
            changed["networks"] = len(data.allowed_networks)
        if (data.all_secrets is None) != (data.secret_ids is None):
            raise InvalidOperationError(_("Send all_secrets and secret_ids together"))
        if data.all_secrets is not None and data.secret_ids is not None:
            secret_ids = set() if data.all_secrets else set(data.secret_ids)
            await self._set_grants(machine, data.all_secrets, secret_ids, data.keys)
            changed["secrets"] = "all" if data.all_secrets else len(secret_ids)
        elif data.keys:
            raise InvalidOperationError(_("Send all_secrets and secret_ids together"))
        await self._flush(_("This environment was changed elsewhere in the meantime"))
        if not changed:
            return
        env.revision += 1
        await self._audit_change(
            p,
            "machine.update",
            "app_secret_machine",
            machine.id,
            **await self._names(env),
            machine=machine.name,
            **changed,
        )
        await self.db.commit()

    async def revoke_machine(self, p: Principal, machine_id: UUID) -> None:
        """From now on every read with this token is refused. The keys the machine had go too; which secrets
        it could read stays, so the owner sees what to replace."""
        await self._account(p)
        machine, env = await self._machine(p, machine_id)
        if machine.revoked_at is not None:
            return
        machine.revoked_at = _now()
        machine.new_ip = machine.new_ip_at = None
        await self.db.execute(delete(AppSecretMachineKey).where(AppSecretMachineKey.machine_id == machine.id))
        env.revision += 1
        await self._audit_change(
            p,
            "machine.revoke",
            "app_secret_machine",
            machine.id,
            **await self._names(env),
            machine=machine.name,
            had_read=machine.last_read_at is not None,
        )
        await self.db.commit()

    async def delete_machine(self, p: Principal, machine_id: UUID) -> None:
        await self._account(p)
        machine, env = await self._machine(p, machine_id)
        await self.db.delete(machine)
        env.revision += 1
        await self._audit_change(
            p,
            "machine.delete",
            "app_secret_machine",
            machine.id,
            **await self._names(env),
            machine=machine.name,
            revoked=machine.revoked_at is not None,
        )
        await self.db.commit()

    async def confirm_ip(self, p: Principal, machine_id: UUID) -> None:
        """The owner knows the new address."""
        await self._account(p)
        machine, env = await self._machine(p, machine_id)
        if machine.new_ip is None:
            return
        ip, machine.new_ip, machine.new_ip_at = machine.new_ip, None, None
        await self._audit_change(
            p,
            "machine.ip_confirm",
            "app_secret_machine",
            machine.id,
            **await self._names(env),
            machine=machine.name,
            address=ip,
        )
        await self.db.commit()

    async def reads(
        self, p: Principal, env_id: UUID, machine_id: UUID | None = None, limit: int = 100
    ) -> list[AppSecretRead]:
        await self._account(p)
        env = await self._env(p, env_id)
        stmt = select(AppSecretRead).where(AppSecretRead.env_id == env.id)
        if machine_id is not None:
            stmt = stmt.where(AppSecretRead.machine_id == machine_id)
        rows = await self.db.scalars(
            stmt.order_by(AppSecretRead.last_at.desc(), AppSecretRead.id.desc()).limit(
                max(1, min(limit, MAX_READS_PAGE))
            )
        )
        return list(rows)


# -------------------------------------------------------------------------------------- the machine side


def parse_login_key(authorization: str) -> tuple[UUID, str]:
    """``Bearer vxma_<machine>_<login key>`` -> (machine id, login key). The token itself (``vxm_``) must
    never be sent: it holds the key to the secrets."""
    value = authorization[7:].strip() if authorization.lower().startswith("bearer ") else ""
    m = LOGIN_KEY.match(value)
    if m is None:
        raise MachineRefusedError(INVALID)
    try:
        raw = base64.urlsafe_b64decode(m.group(1) + "==")
    except (binascii.Error, ValueError):
        raise MachineRefusedError(INVALID) from None
    return UUID(bytes=raw), m.group(2)


def ip_allowed(ip: str | None, networks: list[str]) -> bool:
    if not networks:
        return True
    try:
        address = ipaddress.ip_address((ip or "").strip())
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    for raw in networks:
        try:
            net = ipaddress.ip_network(raw, strict=False)
        except ValueError:
            continue
        if address.version == net.version and address in net:
            return True
    return False


class MachineReader:
    def __init__(self, db: AsyncSession, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.audit = AuditService(db)

    async def pull(self, authorization: str, meta: RequestMeta) -> dict[str, Any]:
        if not self.settings.vault_enabled:
            raise NotFoundError(_("The vault is switched off on this server"))
        machine_id, login_key = parse_login_key(authorization)
        # With a row lock: two reads at the same moment do not both find "a new address".
        row = (
            await self.db.execute(
                select(AppSecretMachine, AppSecretEnvironment, AppSecretApp, User)
                .join(AppSecretEnvironment, AppSecretEnvironment.id == AppSecretMachine.env_id)
                .join(AppSecretApp, AppSecretApp.id == AppSecretEnvironment.app_id)
                .join(User, User.id == AppSecretEnvironment.user_id)
                .where(AppSecretMachine.id == machine_id)
                .with_for_update(of=AppSecretMachine)
                .execution_options(populate_existing=True)
            )
        ).first()
        if row is None or not hmac.compare_digest(hash_token(login_key), row[0].auth_hash):
            raise MachineRefusedError(INVALID)
        machine, env, app, owner = row
        now = _now()
        names = {"app": app.name, "environment": env.name, "machine": machine.name}
        refusal = None
        if machine.revoked_at is not None or not owner.is_active:
            refusal = REVOKED
        elif machine.expires_at <= now:
            refusal = EXPIRED
        elif not ip_allowed(meta.ip_address, list(machine.allowed_networks or [])):
            refusal = IP_DENIED
        if refusal is not None:
            await self._refuse(machine, refusal, names, meta, now)
            raise MachineRefusedError(refusal)

        stmt = (
            select(AppSecretVersion, AppSecretMachineKey.key_wrapped)
            .join(AppSecret, AppSecret.id == AppSecretVersion.secret_id)
            .join(
                AppSecretMachineKey,
                (AppSecretMachineKey.version_id == AppSecretVersion.id)
                & (AppSecretMachineKey.machine_id == machine.id),
            )
            .where(AppSecret.env_id == env.id)
            .order_by(AppSecret.created_at, AppSecret.id)
        )
        if not machine.all_secrets:
            stmt = stmt.join(
                AppSecretGrant,
                (AppSecretGrant.secret_id == AppSecret.id) & (AppSecretGrant.machine_id == machine.id),
            )
        secrets: dict[UUID, dict[str, Any]] = {}
        for version, key_wrapped in await self.db.execute(stmt):
            secrets.setdefault(version.secret_id, {"id": str(version.secret_id), PREVIOUS: None})[
                version.state
            ] = {
                "id": str(version.id),
                "version": version.version,
                "key_wrapped": key_wrapped,
                "value_enc": version.value_enc,
            }
        delivered = [s for s in secrets.values() if s.get(CURRENT)]
        versions = {s["id"]: s[CURRENT]["version"] for s in delivered}

        new_ip = self._note_ip(machine, meta.ip_address, now)
        machine.last_read_at, machine.last_ip, machine.last_versions = now, meta.ip_address, versions
        await self._log(machine, "ok", versions, meta, now)
        if new_ip is not None:
            first = len(machine.known_ips) == 1
            await self.audit.record(
                "app_secrets.machine.new_ip",
                Actor.system(f"machine:{machine.name}", meta),
                target_type="app_secret_machine",
                target_id=machine.id,
                details={**names, "first": first},
            )
            if not first:
                machine.new_ip, machine.new_ip_at = meta.ip_address, now
        await self.db.commit()
        if new_ip is not None and machine.new_ip is not None:
            ntfy.later(
                self.settings,
                f"app-secrets-new-ip:{machine.id}",
                _("App secrets read from a new IP address"),
                _(
                    (
                        "The machine {machine} ({app}, {environment}) read its secrets from an IP address it "
                        "never used before. Not expected? Revoke its token under App secrets and replace "
                        "the secrets it could read."
                    ),
                    **names,
                ),
                priority=ntfy.WAARSCHUWING,
                tags=("warning", "key"),
                click=f"{PAGE}?env={env.id}",
            )
        return {
            "machine": {
                "id": str(machine.id),
                "name": machine.name,
                "expires_at": machine.expires_at.astimezone(UTC).isoformat(),
            },
            "app": app.name,
            "environment": env.name,
            "revision": env.revision,
            "server_time": now.isoformat(),
            "secrets": delivered,
        }

    @staticmethod
    def _note_ip(machine: AppSecretMachine, ip: str | None, now: datetime) -> str | None:
        """Remember the address; returns it when the machine never read from it before. An IPv6 /64 counts
        as one place, because a connection uses another address of it whenever it likes."""
        place = network_of(ip)
        if place is None:
            return None
        known = [dict(k) for k in (machine.known_ips or [])]
        stamp = now.isoformat()
        for k in known:
            if k.get("place") == place:
                k["last"], k["ip"] = stamp, ip
                machine.known_ips = known
                return None
        known.append({"place": place, "ip": ip, "first": stamp, "last": stamp})
        machine.known_ips = sorted(known, key=lambda k: str(k.get("last")))[-MAX_KNOWN_IPS:]
        return place

    async def _log(
        self,
        machine: AppSecretMachine,
        outcome: str,
        versions: dict[str, int],
        meta: RequestMeta,
        now: datetime,
    ) -> bool:
        """One row per day for the same read (address, outcome, versions); True when it is a new row."""
        canonical = json.dumps([network_of(meta.ip_address), outcome, sorted(versions.items())])
        digest = hashlib.sha256(canonical.encode()).hexdigest()
        day = now.replace(hour=0, minute=0, second=0, microsecond=0)
        updated = await self.db.execute(
            update(AppSecretRead)
            .where(
                AppSecretRead.machine_id == machine.id,
                AppSecretRead.digest == digest,
                AppSecretRead.first_at >= day,
            )
            .values(count=AppSecretRead.count + 1, last_at=now, ip=meta.ip_address)
        )
        if updated.rowcount:
            return False
        self.db.add(
            AppSecretRead(
                machine_id=machine.id,
                env_id=machine.env_id,
                first_at=now,
                last_at=now,
                count=1,
                ip=meta.ip_address,
                client=(meta.user_agent or "")[:64] or None,
                outcome=outcome,
                versions=versions,
                digest=digest,
            )
        )
        await self.db.execute(
            delete(AppSecretRead).where(
                AppSecretRead.machine_id == machine.id, AppSecretRead.last_at < now - READS_KEPT
            )
        )
        return True

    async def _refuse(
        self, machine: AppSecretMachine, code: str, names: dict[str, str], meta: RequestMeta, now: datetime
    ) -> None:
        """A refused read of a known machine: in the list of reads, and the first one of the day in the audit
        log and as a notification."""
        outcome = OUTCOMES[code]
        if not await self._log(machine, outcome, {}, meta, now):
            await self.db.commit()
            return
        await self.audit.record(
            "app_secrets.machine.denied",
            Actor.system(f"machine:{machine.name}", meta),
            outcome="denied",
            target_type="app_secret_machine",
            target_id=machine.id,
            details={**names, "reason": outcome},
        )
        await self.db.commit()
        title, text, priority = {
            IP_DENIED: (
                _("Machine token used from an IP address that is not allowed"),
                _(
                    (
                        "Someone tried to read the secrets of {machine} ({app}, {environment}) from an IP "
                        "address outside its allowed networks. Vault-X refused. Did the machine move? Then "
                        "change its networks. Otherwise revoke the token and replace its secrets."
                    ),
                    **names,
                ),
                ntfy.DEGRADED,
            ),
            EXPIRED: (
                _("Machine token expired"),
                _(
                    (
                        "The machine {machine} ({app}, {environment}) asked for its secrets with an expired "
                        "token. It keeps running on its copy, but gets no new values. Renew the token under "
                        "App secrets."
                    ),
                    **names,
                ),
                ntfy.WAARSCHUWING,
            ),
            REVOKED: (
                _("Revoked machine token used"),
                _(
                    (
                        "The machine {machine} ({app}, {environment}) asked for its secrets with a revoked "
                        "token. Vault-X refused."
                    ),
                    **names,
                ),
                ntfy.INFO,
            ),
        }[code]
        ntfy.later(
            self.settings,
            f"app-secrets-{outcome}:{machine.id}",
            title,
            text,
            priority=priority,
            tags=("warning", "key"),
            click=f"{PAGE}?env={machine.env_id}",
        )
