"""Foute aanmeldpogingen (of aanvragen) tellen per sleutel.

:class:`SharedAttempts` telt mislukte aanmeldingen in de database, voor alle nodes samen en ook na een
herstart: de LDAP-paden (testknop met een gebruiker, inloggen via LDAP; zonder deze rem is VaultX een
manier om wachtwoorden in Authentik te raden, Authentik telt zelf ook mee) en het token-endpoint van de
kluis (per IP).

:class:`Attempts` is een snelheidsgrens in het geheugen van deze node, zoals voor de prelogin van de
Bitwarden-apps (backlog 148). Een sleutel zonder poging in het grootste venster dat ooit gevraagd werd
(minstens een uur) verdwijnt bij een opruimbeurt, zodat het geheugen niet groeit met elk nieuw IP-adres.
"""

from __future__ import annotations

import hashlib
import time
from collections import deque
from datetime import timedelta
from threading import Lock

from sqlalchemy import delete, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.network import network_of
from app.models import FailedAttempt


def address_keys(ip: str | None) -> list[str]:
    """The key of a limit per address (one IPv6 /64 counts as one address), or none without an address."""
    return [f"ip:{network_of(ip)}"] if ip else []


class Attempts:
    PRUNE_EVERY = 256
    """Om de hoeveel geregistreerde pogingen een opruimbeurt."""
    MIN_AGE = 3600.0
    """Een sleutel blijft minstens zo lang na zijn laatste poging (en minstens het grootste venster)."""
    MAX_KEYS = 50_000
    """Meer sleutels: de oudste gaan weg, ook als ze nog binnen het venster vallen."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._fails: dict[str, deque[float]] = {}
        self._calls = 0
        self._max_window = 0.0

    def __len__(self) -> int:
        return len(self._fails)

    def blocked(self, keys: list[str], limit: int, window: float) -> bool:
        now = time.monotonic()
        with self._lock:
            self._max_window = max(self._max_window, window)
            for k in keys:
                q = self._fails.get(k)
                while q and now - q[0] > window:
                    q.popleft()
                if q and len(q) >= limit:
                    return True
        return False

    def fail(self, keys: list[str]) -> None:
        now = time.monotonic()
        with self._lock:
            for k in keys:
                self._fails.setdefault(k, deque(maxlen=100)).append(now)
            self._calls += 1
            if self._calls % self.PRUNE_EVERY == 0 or len(self._fails) > self.MAX_KEYS:
                self._prune(now)

    def allow(self, keys: list[str], limit: int, window: float) -> bool:
        """Snelheidsgrens: False als er al ``limit`` aanvragen in ``window`` seconden waren; anders
        telt deze aanvraag mee en is het True."""
        if self.blocked(keys, limit, window):
            return False
        self.fail(keys)
        return True

    def _prune(self, now: float) -> None:
        """Onder de lock: sleutels zonder recente poging weg, en hoogstens MAX_KEYS."""
        age = max(self.MIN_AGE, self._max_window)
        for k in [k for k, q in self._fails.items() if not q or now - q[-1] > age]:
            del self._fails[k]
        extra = len(self._fails) - self.MAX_KEYS
        if extra > 0:
            for k in sorted(self._fails, key=lambda k: self._fails[k][-1])[:extra]:
                del self._fails[k]

    def clear(self, keys: list[str]) -> None:
        with self._lock:
            for k in keys:
                self._fails.pop(k, None)

    def reset(self) -> None:
        with self._lock:
            self._fails.clear()


class SharedAttempts:
    KEEP = timedelta(days=7)
    """Zo lang blijft een poging staan; een langer venster telt dus maar een week terug."""

    def __init__(self, scope: str) -> None:
        self.scope = scope

    @staticmethod
    def _hash(key: str) -> str:
        return hashlib.sha256(key.encode()).hexdigest()

    async def blocked(self, db: AsyncSession, keys: list[str], limit: int, window: float) -> bool:
        since = func.clock_timestamp() - timedelta(seconds=window)
        for key in keys:
            n = await db.scalar(
                select(func.count()).where(
                    FailedAttempt.scope == self.scope,
                    FailedAttempt.key == self._hash(key),
                    FailedAttempt.at > since,
                )
            )
            if (n or 0) >= limit:
                return True
        return False

    async def add(self, db: AsyncSession, keys: list[str]) -> None:
        """Counts the attempt inside the caller's transaction; the caller commits."""
        await db.execute(insert(FailedAttempt), [{"scope": self.scope, "key": self._hash(k)} for k in keys])

    async def fail(self, db: AsyncSession, keys: list[str]) -> None:
        """Telt de poging en bewaart meteen: de aanroeper gooit daarna een fout, en die mag de teller
        niet mee terugdraaien."""
        if not keys:
            return
        await db.execute(delete(FailedAttempt).where(FailedAttempt.at < func.clock_timestamp() - self.KEEP))
        await self.add(db, keys)
        await db.commit()

    async def forget(self, db: AsyncSession, keys: list[str]) -> None:
        """Back to 0 inside the caller's transaction; the caller commits."""
        await db.execute(
            delete(FailedAttempt).where(
                FailedAttempt.scope == self.scope, FailedAttempt.key.in_([self._hash(k) for k in keys])
            )
        )

    async def clear(self, db: AsyncSession, keys: list[str]) -> None:
        await self.forget(db, keys)
        await db.commit()


# Inloggen via LDAP: per gebruiker en per IP-adres; grens en venster staan in de instellingen.
LDAP_LOGIN = SharedAttempts("ldap_login")


# Password sign-in from outside, per address: every refused attempt counts the same, whatever the reason
# (unknown name, wrong password, locked, no second step). Limit and window are settings.
EXTERNAL_LOGIN = SharedAttempts("external_login")


# Wrong second steps after a right (master) password, per account: see services/lockout.py. The limit is
# the one of the account itself; the window is as long as an attempt is kept.
SECOND_STEP = SharedAttempts("second_step")
SECOND_STEP_WINDOW = SharedAttempts.KEEP.total_seconds()


# Testknop van de LDAP-outpost met een gewone gebruiker: 5 fouten per gebruiker per kwartier.
LDAP_TEST = SharedAttempts("ldap_test")
LDAP_TEST_LIMIT = 5
LDAP_TEST_WINDOW = 15 * 60


# Token-endpoint van de kluis (wachtwoord, API-sleutel, Send): naast de blokkering per account ook
# een grens per IP-adres, tegen raden over veel accounts of Sends heen.
IDENTITY_IP = SharedAttempts("identity_ip")
IDENTITY_IP_LIMIT = 30
IDENTITY_IP_WINDOW = 15 * 60


# Prelogin van de kluis (backlog 148, zoals Vaultwarden 1.37.3): zonder login te bevragen, dus een
# grens per IP-adres. Een app vraagt het één keer per aanmelding; 60 per minuut stoort dus niemand.
PRELOGIN_IP = Attempts()
PRELOGIN_IP_LIMIT = 60
PRELOGIN_IP_WINDOW = 60

# Inloggen met apparaat (backlog 194): aanvragen zonder token, per IP. Opnieuw versturen in de app is
# een nieuwe aanvraag; 10 per kwartier laat dat ruim toe.
AUTH_REQUEST_IP = Attempts()
AUTH_REQUEST_IP_LIMIT = 10
AUTH_REQUEST_IP_WINDOW = 15 * 60
# Het antwoord opvragen: de gsm-apps vragen elke 4 seconden, 15 minuten lang.
AUTH_RESPONSE_IP = Attempts()
AUTH_RESPONSE_IP_LIMIT = 120
AUTH_RESPONSE_IP_WINDOW = 60
