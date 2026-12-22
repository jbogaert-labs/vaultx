"""Beveiligingsmeldingen bovenaan Mijn kluis (backlog 44), zonder e-mail.

Bitwarden mailt bij een nieuw apparaat of bij noodtoegang; VaultX toont het bovenaan *Mijn kluis*
tot je op *Gezien* klikt. Alles komt uit gegevens die er al zijn (apparaten en de auditlog), van de
laatste ``WINDOW_DAYS`` dagen en na het laatste *Gezien*:

- een nieuw apparaat of nieuwe browser aangemeld (niet het allereerste apparaat van de kluis);
- minstens ``FAILED_THRESHOLD`` mislukte aanmeldingen met je master password;
- noodtoegang tot jouw kluis aangevraagd, bekeken of overgenomen door je vertrouwde persoon;
- een passkey gekoppeld om je kluis te ontgrendelen (backlog 265): daarmee gaat de kluis open zonder
  master password, dus die zie je altijd, ook als de plugin intussen uit staat.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.i18n import N_, _
from app.models import AuditLog, User, VaultAccount, VaultDevice, WebAuthnCredential
from app.services.vault_auth import device_type_name

WINDOW_DAYS = 30
FAILED_THRESHOLD = 3
MAX_DEVICES = 10
MAX_PASSKEYS = 10
EMERGENCY = {
    "vault.emergency.request": N_("Your trusted person requested emergency access to your vault"),
    "vault.emergency.view": N_("Your trusted person viewed your vault through emergency access"),
    "vault.emergency.takeover": N_("Your trusted person took over your vault through emergency access"),
}


@dataclass(slots=True)
class Notice:
    kind: str  # device | failed_logins | account_locked | identity | domains | emergency | passkey
    level: str  # info | warn | bad
    at: datetime
    title: str
    detail: str

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


class VaultNotices:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    @staticmethod
    def since(user: User, account: VaultAccount | None, now: datetime) -> datetime:
        start = now - timedelta(days=WINDOW_DAYS)
        seen = account.notices_seen_at if account else user.notices_seen_at
        return max(start, seen) if seen else start

    async def _devices(self, user_id: UUID, since: datetime) -> list[Notice]:
        first = await self.db.scalar(
            select(VaultDevice.id)
            .where(VaultDevice.user_id == user_id)
            .order_by(VaultDevice.created_at)
            .limit(1)
        )
        rows = list(
            await self.db.scalars(
                select(VaultDevice)
                .where(
                    VaultDevice.user_id == user_id, VaultDevice.created_at > since, VaultDevice.id != first
                )
                .order_by(VaultDevice.created_at.desc())
                .limit(MAX_DEVICES)
            )
        )
        out: list[Notice] = []
        for d in rows:
            ip = await self.db.scalar(
                select(AuditLog.ip_address)
                .where(
                    AuditLog.action == "vault.login",
                    AuditLog.target_id == str(user_id),
                    AuditLog.details["device_id"].astext == str(d.id),
                )
                .order_by(AuditLog.id)
                .limit(1)
            )
            state = _(" (signed out in the meantime)") if d.revoked_at else ""
            out.append(
                Notice(
                    "device",
                    "info",
                    d.created_at,
                    _("New device signed in: {name}", name=d.name),
                    _(
                        (
                            "{value}{value2}{state}. Wasn't that you? Sign it out under Apps, devices and "
                            "security and change your master password."
                        ),
                        value=device_type_name(d.type),
                        value2=_(", from {ip}", ip=ip) if ip else "",
                        state=state,
                    ),
                )
            )
        return out

    async def _failed(self, user_id: UUID, since: datetime) -> list[Notice]:
        count, last = (
            await self.db.execute(
                select(func.count(), func.max(AuditLog.occurred_at)).where(
                    AuditLog.action == "vault.login",
                    AuditLog.outcome.in_(("failure", "denied")),
                    AuditLog.target_id == str(user_id),
                    AuditLog.occurred_at > since,
                )
            )
        ).one()
        if count < FAILED_THRESHOLD or last is None:
            return []
        ips = list(
            await self.db.scalars(
                select(AuditLog.ip_address)
                .where(
                    AuditLog.action == "vault.login",
                    AuditLog.outcome.in_(("failure", "denied")),
                    AuditLog.target_id == str(user_id),
                    AuditLog.occurred_at > since,
                    AuditLog.ip_address.is_not(None),
                )
                .distinct()
                .limit(5)
            )
        )
        where = _(" from {value}", value=", ".join(ips)) if ips else ""
        return [
            Notice(
                "failed_logins",
                "warn",
                last,
                _("{count} failed sign-ins with your master password", count=count),
                _(
                    (
                        "Someone tried to log in to your vault{where}. If it wasn't you, change your "
                        "master password and turn on two-step login."
                    ),
                    where=where,
                ),
            )
        ]

    async def _account_locked(self, user_id: UUID, since: datetime) -> list[Notice]:
        """Security review VX-35: the lock no longer shows at sign-in, so its owner sees it here."""
        rows = (
            await self.db.execute(
                select(AuditLog.occurred_at, AuditLog.ip_address)
                .where(
                    AuditLog.action == "auth.login",
                    AuditLog.target_id == str(user_id),
                    AuditLog.details["locked_minutes"].is_not(None),
                    AuditLog.occurred_at > since,
                )
                .order_by(AuditLog.occurred_at.desc())
                .limit(1)
            )
        ).all()
        return [
            Notice(
                "account_locked",
                "warn",
                at,
                _("Password sign-in to your Vault-X account was locked"),
                _(
                    "Too many wrong passwords{where}; sign-in with your password was blocked for a while. If "
                    "it wasn't you, change your password and turn on a second step.",
                    where=_(" from {value}", value=ip) if ip else "",
                ),
            )
            for at, ip in rows
        ]

    async def _identities(self, user_id: UUID, since: datetime) -> list[Notice]:
        """A newly linked Authentik account signs in to this VaultX account."""
        rows = (
            await self.db.execute(
                select(AuditLog.occurred_at, AuditLog.ip_address, AuditLog.details)
                .where(
                    AuditLog.action == "user.identity_linked",
                    AuditLog.outcome == "success",
                    AuditLog.target_id == str(user_id),
                    AuditLog.occurred_at > since,
                )
                .order_by(AuditLog.occurred_at.desc())
                .limit(MAX_DEVICES)
            )
        ).all()
        return [
            Notice(
                "identity",
                "warn",
                at,
                _(
                    "Authentik account linked: {value}",
                    value=(details or {}).get("identity") or (details or {}).get("email") or "?",
                ),
                _(
                    "{where}It can now sign in to your Vault-X account. Wasn't that you? Remove it under My "
                    "account > Authentik accounts and change your password.",
                    where=_("From {ip}. ", ip=ip) if ip else "",
                ),
            )
            for at, ip, details in rows
        ]

    async def _domains(self, user_id: UUID, since: datetime) -> list[Notice]:
        """The equivalent domains decide where logins are offered."""
        rows = (
            await self.db.execute(
                select(AuditLog.occurred_at, AuditLog.ip_address)
                .where(
                    AuditLog.action == "vault.domains.update",
                    AuditLog.outcome == "success",
                    AuditLog.target_id == str(user_id),
                    AuditLog.occurred_at > since,
                )
                .order_by(AuditLog.occurred_at.desc())
                .limit(1)
            )
        ).all()
        return [
            Notice(
                "domains",
                "info",
                at,
                _("Equivalent domains changed"),
                _(
                    "{where}Logins are now also offered on the sites in these groups. Wasn't that you? Check "
                    "the list under My vault > Equivalent domains and change your master password.",
                    where=_("From {ip}. ", ip=ip) if ip else "",
                ),
            )
            for at, ip in rows
        ]

    async def _emergency(self, user_id: UUID, since: datetime) -> list[Notice]:
        rows = (
            await self.db.execute(
                select(AuditLog.action, AuditLog.occurred_at, AuditLog.actor_label)
                .where(
                    AuditLog.action.in_(tuple(EMERGENCY)),
                    AuditLog.details["grantor"].astext == str(user_id),
                    AuditLog.occurred_at > since,
                )
                .order_by(AuditLog.occurred_at.desc())
                .limit(10)
            )
        ).all()
        out = []
        for action, at, who in rows:
            detail = _("By {who}.", who=who) if who else ""
            if action == "vault.emergency.request":
                detail += _(
                    " If you don't want that, deny it under Emergency access before the waiting time is over."
                )
            out.append(
                Notice(
                    "emergency",
                    "bad" if action != "vault.emergency.request" else "warn",
                    at,
                    _(EMERGENCY[action]),
                    detail.strip(),
                )
            )
        return out

    async def _unlock_passkeys(self, user_id: UUID, since: datetime) -> list[Notice]:
        rows = (
            await self.db.execute(
                select(AuditLog.occurred_at, AuditLog.ip_address, AuditLog.details)
                .where(
                    AuditLog.action == "vault.passkey_unlock.add",
                    AuditLog.outcome == "success",
                    AuditLog.target_id == str(user_id),
                    AuditLog.occurred_at > since,
                )
                .order_by(AuditLog.occurred_at.desc())
                .limit(MAX_PASSKEYS)
            )
        ).all()
        ids: dict[str, UUID] = {}
        for _at, _ip, details in rows:
            try:
                ids[str(details["passkey_id"])] = UUID(str(details["passkey_id"]))
            except (KeyError, TypeError, ValueError):
                continue
        still = (
            {
                str(i)
                for i in await self.db.scalars(
                    select(WebAuthnCredential.id).where(
                        WebAuthnCredential.id.in_(list(ids.values())), WebAuthnCredential.user_id == user_id
                    )
                )
            }
            if ids
            else set()
        )
        out: list[Notice] = []
        for at, ip, details in rows:
            details = details or {}
            pid = str(details.get("passkey_id") or "")
            gone = pid in ids and pid not in still
            out.append(
                Notice(
                    "passkey",
                    "info" if gone else "warn",
                    at,
                    _("Passkey to unlock linked: {value}", value=details.get("name") or _("without a name")),
                    f"{_('From {ip}. ', ip=ip) if ip else ''}"
                    + (
                        _("Removed again in the meantime.")
                        if gone
                        else _(
                            "With it your vault opens without the master password. Wasn't that "
                            "you? Remove it under Apps, devices and security > Unlock with a "
                            "passkey and change your master password."
                        )
                    ),
                )
            )
        return out

    async def list(
        self, user: User, account: VaultAccount | None, now: datetime | None = None
    ) -> dict[str, Any]:
        """Without a vault only what concerns the VaultX account itself: blocked sign-in, linked identity."""
        now = now or datetime.now(UTC)
        since = self.since(user, account, now)
        notices = [
            *await self._account_locked(user.id, since),
            *await self._identities(user.id, since),
        ]
        if account:
            notices += [
                *await self._emergency(user.id, since),
                *await self._failed(user.id, since),
                *await self._domains(user.id, since),
                *await self._unlock_passkeys(user.id, since),
                *await self._devices(user.id, since),
            ]
        notices.sort(key=lambda n: n.at, reverse=True)
        return {"since": since, "notices": [n.as_dict() for n in notices]}

    async def dismiss(self, user: User, account: VaultAccount | None, now: datetime | None = None) -> None:
        (account or user).notices_seen_at = now or datetime.now(UTC)
        await self.db.commit()
