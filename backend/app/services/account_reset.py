"""Accountherstel vanaf de loginpagina: de gebruiker vraagt een code, de beheerder lost hem in.

1. Loginpagina: de gebruiker vult zijn login in en krijgt een code, bv.
   ``carol@example.com.K7QM-3XPA-9D2F-HJ4N``. Voor elke invoer hetzelfde antwoord: de server zoekt
   het account op dat moment niet op, dus niemand leert of een account bestaat.
2. De gebruiker geeft de code aan de beheerder; die voert ``python -m app.cli reset-account
   <code>`` uit. Pas dan zoekt VaultX het account, en enkel een openstaand, niet verlopen
   verzoek met precies die code telt. Een zelfverzonnen code voor een andere naam werkt niet.
"""

from __future__ import annotations

import ipaddress
import logging
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import RequestMeta
from app.core.errors import TooManyAttemptsError, VaultXError
from app.core.i18n import _
from app.core.security import hash_token
from app.models import AccountResetRequest

log = logging.getLogger(__name__)

# Zo lang kan de beheerder de code inlossen (de gebruiker moet hem eerst bereiken).
REQUEST_HOURS = 24
# Nooit meer openstaande verzoeken dan dit: de pagina is zonder login bereikbaar. Daarbinnen ook
# per login en per adres een grens (VX-12), zodat één bron de tabel niet voor iedereen vult.
MAX_OPEN_REQUESTS = 500
# Per login from one network (an IPv4 address or an IPv6 /64), and per login in total: someone else
# can't use up the requests of your login from one place, and rotating IPv6 addresses within one /64
# counts as one place.
MAX_PER_LOGIN = 3
MAX_PER_LOGIN_TOTAL = 20
MAX_PER_ADDRESS = 10
MAX_LOGIN_LENGTH = 320
# Hoofdletters en cijfers zonder 0/O en 1/I: wordt soms voorgelezen of overgetypt.
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


@dataclass(slots=True)
class ResetCode:
    code: str
    expires_at: datetime


def _secret() -> str:
    return "-".join("".join(secrets.choice(_ALPHABET) for _unused in range(4)) for _unused in range(4))


def _normalize(login: str) -> str:
    return login.strip().lower()


def split_code(code: str) -> tuple[str, str]:
    """``<login>.<geheim>`` -> (login, geheim). Het geheim bevat geen punt."""
    login, sep, secret = code.strip().rpartition(".")
    secret = secret.upper().replace(" ", "")
    if not sep or not login or len(secret) != 19:
        raise VaultXError(_("This is not a valid recovery code (expected: login.XXXX-XXXX-XXXX-XXXX)"))
    return _normalize(login), secret


def network_of(ip: str | None) -> str | None:
    """The place a request comes from: the IPv4 address, or the /64 network of an IPv6 address."""
    if not ip:
        return None
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if isinstance(addr, ipaddress.IPv6Address):
        if addr.ipv4_mapped is not None:
            return str(addr.ipv4_mapped)
        return str(ipaddress.IPv6Network((addr, 64), strict=False))
    return str(addr)


async def create_request(db: AsyncSession, login: str, meta: RequestMeta) -> ResetCode:
    """Nieuwe code voor deze login. Een vorige openstaande code voor dezelfde login blijft geldig
    (VX-12): wie een code voor andermans login vraagt, maakt de code die die persoon net aan de
    beheerder gaf niet ongeldig. Lukt bewaren niet, dan zegt het antwoord dat eerlijk (429)."""
    name = _normalize(login)[:MAX_LOGIN_LENGTH]
    now = datetime.now(UTC)
    expires = now + timedelta(hours=REQUEST_HOURS)
    secret = _secret()
    code = f"{name}.{secret}"
    # Opruimen: verlopen of gebruikte verzoeken.
    await db.execute(
        delete(AccountResetRequest).where(
            or_(AccountResetRequest.expires_at <= now, AccountResetRequest.used_at.is_not(None))
        )
    )
    await db.commit()
    total = await db.scalar(select(func.count()).select_from(AccountResetRequest)) or 0
    here = network_of(meta.ip_address)
    open_rows = (
        await db.execute(
            select(AccountResetRequest.login, AccountResetRequest.ip_address).limit(MAX_OPEN_REQUESTS + 1)
        )
    ).all()
    login_total = sum(1 for row in open_rows if row.login == name)
    same_login = sum(1 for row in open_rows if row.login == name and network_of(row.ip_address) == here)
    same_address = sum(1 for row in open_rows if here is not None and network_of(row.ip_address) == here)
    if (
        total >= MAX_OPEN_REQUESTS
        or same_login >= MAX_PER_LOGIN
        or login_total >= MAX_PER_LOGIN_TOTAL
        or same_address >= MAX_PER_ADDRESS
    ):
        log.warning(
            "Recovery request refused: %s open in total, %s for this login, %s from this address",
            total,
            same_login,
            same_address,
        )
        raise TooManyAttemptsError(
            _(
                "There are already enough open recovery requests. Give the administrator the code you "
                "already received, or try again tomorrow."
            )
        )
    db.add(
        AccountResetRequest(
            login=name,
            code_hash=hash_token(secret),
            created_at=now,
            expires_at=expires,
            ip_address=meta.ip_address,
        )
    )
    await db.commit()
    return ResetCode(code=code, expires_at=expires)


async def redeem(db: AsyncSession, code: str) -> AccountResetRequest:
    """Beheerder (CLI): het openstaande verzoek bij deze code, meteen als gebruikt gemarkeerd.
    Commit niet; de aanroeper doet de reset in dezelfde transactie."""
    login, secret = split_code(code)
    req = await db.scalar(
        select(AccountResetRequest)
        .where(AccountResetRequest.code_hash == hash_token(secret))
        .with_for_update()
    )
    if req is None or req.login != login:
        raise VaultXError(_("Unknown recovery code. Have the user ask for a new one on the login page."))
    if req.used_at is not None:
        raise VaultXError(_("This recovery code has already been used. Have the user ask for a new one."))
    if req.expires_at <= datetime.now(UTC):
        raise VaultXError(_("This recovery code has expired. Have the user ask for a new one."))
    req.used_at = datetime.now(UTC)
    # De andere open codes voor dezelfde login zijn nu overbodig.
    await db.execute(
        delete(AccountResetRequest).where(
            AccountResetRequest.login == login,
            AccountResetRequest.id != req.id,
            AccountResetRequest.used_at.is_(None),
        )
    )
    return req
