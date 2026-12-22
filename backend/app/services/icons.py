"""Websitepictogrammen voor de Bitwarden-clients (GET /icons/{domein}/icon.png).

De apps tonen naast elk login-item het pictogram van de website. VaultX haalt
dat zelf op bij de website (zoals Vaultwarden), zodat geen externe dienst ziet
welke sites in je kluis staan.

Bescherming tegen misbruik als proxy naar het interne netwerk (SSRF):
- alleen domeinnamen, geen IP-adressen of poorten;
- elk adres wordt opgelost en gecontroleerd vlak voor de verbinding (ook na een
  redirect), en de verbinding gaat naar precies dat adres: DNS-rebinding helpt niet;
- private, loopback- en link-local adressen enkel voor domeinen die VaultX zelf
  kent uit de NPM-koppelingen of de catalogus (je eigen apps achter NPM);
- kleine limieten op grootte, redirects en tijd; alleen echte afbeeldingen (geen SVG).

Je eigen apps achter NPM staan vaak achter Authentik (forward-auth): dan stuurt de domeinnaam door
naar de loginpagina van Authentik. Daarom probeert VaultX voor die apps eerst het adres
waar NPM naartoe doorstuurt (forward host en poort) of de URL uit de catalogus, rechtstreeks op het
LAN. Die interne adressen hebben vaak een zelfondertekend certificaat; voor een pictogram
controleert VaultX daar het certificaat niet (enkel afbeeldingen, nooit iets anders).
"""

from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import logging
import re
import socket
import ssl
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpcore
import httpx

log = logging.getLogger(__name__)

DOMAIN_RE = re.compile(r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$")
MAX_PAGE_BYTES = 512 * 1024
MAX_ICON_BYTES = 256 * 1024
MAX_REDIRECTS = 3
# Per connect/read. A site that does not answer must not hold anything up: an app that no longer
# exists used to take up to a minute (several addresses, each with its own timeout).
TIMEOUT = 3.0
# All attempts for one domain together (upstreams, https, http, the icon itself).
TOTAL_SECONDS = 8.0
CACHE_ENTRIES = 1000
CACHE_SECONDS = 7 * 24 * 3600
# A missed icon (the app was down, or is gone) is tried again after a few hours, not on every page.
MISS_SECONDS = 6 * 3600
# At most this many fetches at the same time per process.
PARALLEL = 8
# A server without outbound internet (or behind a firewall that drops the traffic) makes every fetch
# wait for its timeout. After this many slow failures in a row, no fetching for a while: pages get the
# neutral icon at once instead of waiting.
SLOW_FAILURE_SECONDS = 2.5
PAUSE_AFTER_FAILURES = 5
PAUSE_SECONDS = 600
USER_AGENT = "Mozilla/5.0 (compatible; VaultX icon fetcher)"


@dataclass(slots=True, frozen=True)
class Icon:
    data: bytes
    content_type: str


def normalize_domain(raw: str) -> str | None:
    domain = raw.strip().lower().rstrip(".")
    try:
        domain = domain.encode("idna").decode("ascii")
    except UnicodeError:
        return None
    return domain if DOMAIN_RE.match(domain) else None


def sniff_image(data: bytes) -> str | None:
    """Inhoudstype op basis van de eerste bytes; SVG en HTML vallen bewust af."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\x00\x00\x01\x00"):
        return "image/x-icon"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class _IconLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[tuple[int, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "link":
            return
        a = {k.lower(): (v or "") for k, v in attrs}
        rel = a.get("rel", "").lower().split()
        href = a.get("href", "").strip()
        if not href or not ({"icon", "apple-touch-icon"} & set(rel)):
            return
        if href.lower().endswith(".svg") or "svg" in a.get("type", ""):
            return
        # Liefst iets van rond 32-64 pixels, daarna groter, daarna de rest.
        size = 0
        m = re.match(r"(\d+)x\d+", a.get("sizes", ""))
        if m:
            size = int(m.group(1))
        score = 100 - abs(48 - size) if size else (40 if "icon" in rel else 30)
        self.links.append((score, href))


def icon_candidates(html: str, page_url: str) -> list[str]:
    parser = _IconLinks()
    # Kapotte HTML: dan blijven enkel de links tot daar, plus /favicon.ico.
    with contextlib.suppress(Exception):
        parser.feed(html)
    urls = [urljoin(page_url, href) for _, href in sorted(parser.links, key=lambda x: -x[0])]
    urls.append(urljoin(page_url, "/favicon.ico"))
    seen: list[str] = []
    for u in urls:
        if urlsplit(u).scheme in ("http", "https") and u not in seen:
            seen.append(u)
    return seen[:4]


class BlockedAddress(Exception):
    pass


# IPv6 prefixes that carry an IPv4 address or reach a cloud metadata service (security review VX-34):
# never treated as public, and never reachable at all.
_NEVER_V6 = (
    ipaddress.ip_network("64:ff9b::/96"),  # NAT64
    ipaddress.ip_network("64:ff9b:1::/48"),  # local NAT64
    ipaddress.ip_network("2002::/16"),  # 6to4
    ipaddress.ip_network("fd00:ec2::/32"),  # AWS metadata over IPv6
)


def _addr(ip: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        return addr.ipv4_mapped
    return addr


def is_public(ip: str) -> bool:
    addr = _addr(ip)
    if isinstance(addr, ipaddress.IPv6Address) and any(addr in n for n in _NEVER_V6):
        return False
    return addr.is_global and not addr.is_multicast


def never_allowed(ip: str) -> bool:
    """Addresses VaultX never fetches from, whatever the caller may reach otherwise (security review
    VX-02): loopback (VaultX itself), link-local (cloud metadata), unspecified, multicast, reserved,
    and the IPv6 prefixes above."""
    addr = _addr(ip)
    if isinstance(addr, ipaddress.IPv6Address) and any(addr in n for n in _NEVER_V6):
        return True
    return (
        addr.is_loopback or addr.is_link_local or addr.is_unspecified or addr.is_multicast or addr.is_reserved
    )


class FetchPolicy:
    """Which private (LAN) addresses one fetch may reach (security review VX-02).

    ``targets``: exact (host, port) pairs, for example the domain of one of your own apps on 80/443 or
    its upstream from NPM. ``lan``: any LAN address (an administrator's own Links). Loopback, link-local
    and the like stay blocked either way (``never_allowed``). Calling the policy with a host name says
    whether that host is one of the targets (port-agnostic, only used to recognise an own app)."""

    def __init__(self, targets: Iterable[tuple[str, int]] = (), *, lan: bool = False) -> None:
        self.targets = frozenset((h.lower(), int(p)) for h, p in targets)
        self.lan = lan
        self._hosts = frozenset(h for h, _p in self.targets)

    @classmethod
    def own_sites(cls, hosts: Iterable[str]) -> FetchPolicy:
        """Domains of your own apps, as served by the reverse proxy: ports 80 and 443 only."""
        return cls((h, p) for h in hosts for p in (80, 443))

    def __call__(self, host: str) -> bool:
        return self.lan or host.lower() in self._hosts

    def allows(self, host: str, port: int) -> bool:
        return self.lan or (host.lower(), int(port)) in self.targets


async def resolve(host: str, port: int) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]) for info in infos]


class _PinnedBackend(httpcore.AsyncNetworkBackend):
    """Lost de host zelf op, controleert het adres en verbindt met precies dat adres."""

    def __init__(self, allow_private: Callable[[str], bool]) -> None:
        self._inner = httpcore.AnyIOBackend()
        self._allow_private = allow_private

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,  # noqa: ASYNC109 - interface van httpcore
        local_address: str | None = None,
        socket_options: Any = None,
    ) -> httpcore.AsyncNetworkStream:
        ips = await resolve(host, port)
        if not ips:
            raise BlockedAddress(host)
        if any(never_allowed(ip) for ip in ips):
            raise BlockedAddress(host)
        if not all(is_public(ip) for ip in ips):
            policy = self._allow_private
            ok = policy.allows(host, port) if isinstance(policy, FetchPolicy) else policy(host)
            if not ok:
                raise BlockedAddress(host)
        return await self._inner.connect_tcp(ips[0], port, timeout, local_address, socket_options)

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


class _PinnedTransport(httpx.AsyncHTTPTransport):
    def __init__(self, allow_private: Callable[[str], bool], *, verify: bool = True) -> None:
        super().__init__()
        # TLS controleert nog steeds de hostnaam (SNI = host uit de URL), enkel de
        # TCP-verbinding gaat naar het gecontroleerde adres. verify=False enkel voor het interne
        # adres van een eigen app (zelfondertekend certificaat), zie hierboven.
        ctx = ssl.create_default_context()
        if not verify:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        self._pool = httpcore.AsyncConnectionPool(
            ssl_context=ctx,
            max_connections=10,
            network_backend=_PinnedBackend(allow_private),
        )


IconFetcher = Callable[..., Awaitable[Icon | None]]


async def _get_limited(client: httpx.AsyncClient, url: str, limit: int) -> tuple[httpx.Response, bytes, str]:
    """GET met eigen redirects (elke stap wordt opnieuw gecontroleerd) en een maximale grootte."""
    for _ in range(MAX_REDIRECTS + 1):
        async with client.stream("GET", url) as resp:
            if resp.is_redirect and "location" in resp.headers:
                url = urljoin(url, resp.headers["location"])
                if urlsplit(url).scheme not in ("http", "https"):
                    raise httpx.InvalidURL(url)
                continue
            body = b""
            async for chunk in resp.aiter_bytes():
                body += chunk
                if len(body) > limit:
                    break
            return resp, body[:limit], url
    raise httpx.TooManyRedirects(url)


async def _icon_from(client: httpx.AsyncClient, starts: list[str], same_host: bool) -> Icon | None:
    """De pagina op het eerste bereikbare adres, daarna de pictogrammen die ze noemt."""
    page_html, page_url = "", ""
    for start in starts:
        try:
            resp, body, final = await _get_limited(client, start, MAX_PAGE_BYTES)
        except (httpx.HTTPError, BlockedAddress, OSError):
            continue
        if same_host and urlsplit(final).hostname != urlsplit(start).hostname:
            # Doorgestuurd naar een andere host (bv. de loginpagina van Authentik): dat
            # pictogram is niet dat van deze app.
            continue
        page_url = final
        if "html" in resp.headers.get("content-type", ""):
            page_html = body.decode(resp.encoding or "utf-8", errors="replace")
        break
    else:
        return None
    for url in icon_candidates(page_html, page_url):
        try:
            resp, body, _ = await _get_limited(client, url, MAX_ICON_BYTES + 1)
        except (httpx.HTTPError, BlockedAddress, OSError):
            continue
        if resp.status_code != 200 or len(body) > MAX_ICON_BYTES:
            continue
        content_type = sniff_image(body)
        if content_type:
            return Icon(body, content_type)
    return None


def _host_port(url: str) -> tuple[str, int]:
    parts = urlsplit(url)
    port = parts.port or (443 if parts.scheme == "https" else 80)
    return (parts.hostname or "").lower(), port


def icon_policy(domain: str, known: dict[str, tuple[str, ...]]) -> FetchPolicy:
    """What the icon fetch for ``domain`` may reach on the LAN: that domain itself on 80/443 when it is one
    of your own apps, and its own upstreams. Never another app's address (security review VX-02)."""
    if domain not in known:
        return FetchPolicy()
    return FetchPolicy([(domain, 80), (domain, 443), *(_host_port(u) for u in known[domain])])


async def fetch_icon(
    domain: str, allow_private: Callable[[str], bool], upstreams: tuple[str, ...] = ()
) -> Icon | None:
    """Pictogram van ``domain``. ``upstreams``: interne adressen van een eigen app (forward host
    uit NPM of de catalogus-URL), die eerst geprobeerd worden, zonder Authentik ervoor."""
    timeout = TIMEOUT
    headers = {"User-Agent": USER_AGENT, "Accept": "text/html,image/*;q=0.8"}
    if upstreams:
        # Only the upstreams themselves, on their own port (security review VX-02).
        targets = FetchPolicy(_host_port(u) for u in upstreams)
        async with httpx.AsyncClient(
            transport=_PinnedTransport(targets, verify=False),
            timeout=timeout,
            follow_redirects=False,
            headers=headers,
        ) as client:
            for base in upstreams:
                icon = await _icon_from(client, [base], same_host=True)
                if icon is not None:
                    return icon
    async with httpx.AsyncClient(
        transport=_PinnedTransport(allow_private), timeout=timeout, follow_redirects=False, headers=headers
    ) as client:
        # Een eigen app (bekend uit NPM of de catalogus) die naar een andere host doorstuurt, stuurt
        # naar Authentik; een gewone site (example.com -> www.example.com) mag dat wel.
        own = allow_private(domain)
        return await _icon_from(client, [f"https://{domain}/", f"http://{domain}/"], same_host=own)


class IconCache:
    """Small LRU per process, also for domains without an icon (tried again less often).

    Hits and misses live in separate LRUs of the same size (VX-17): a flood of made-up domains
    (all misses) only pushes out other misses, never the icons of the sites in use.

    A fetch runs as a background task: a caller can wait for it for a limited time (``lookup`` with
    ``wait``) and get "not yet" instead of holding its request open; the result lands in the cache
    for the next request."""

    def __init__(self, fetcher: IconFetcher = fetch_icon, max_entries: int = CACHE_ENTRIES) -> None:
        self._fetcher = fetcher
        self._max = max_entries
        self._entries: OrderedDict[str, tuple[float, Icon | None]] = OrderedDict()
        self._misses: OrderedDict[str, tuple[float, Icon | None]] = OrderedDict()
        self._inflight: dict[str, asyncio.Task[Icon | None]] = {}
        self._limit = asyncio.Semaphore(PARALLEL)
        self._slow_failures = 0
        self._paused_until = 0.0

    @property
    def paused(self) -> bool:
        """True while fetching is paused after a row of slow failures (no outbound internet?)."""
        return self._paused_until > time.monotonic()

    def _note(self, icon: Icon | None, seconds: float) -> None:
        if icon is not None or seconds < SLOW_FAILURE_SECONDS:
            self._slow_failures = 0
            return
        self._slow_failures += 1
        if self._slow_failures >= PAUSE_AFTER_FAILURES and not self.paused:
            self._paused_until = time.monotonic() + PAUSE_SECONDS
            log.warning(
                "Icons: %d fetches in a row got no answer in time; no fetching for %d minutes "
                "(no outbound internet? set VAULTX_VAULT_ICONS=false to turn icons off)",
                self._slow_failures,
                PAUSE_SECONDS // 60,
            )

    async def _fetch(
        self, domain: str, allow_private: Callable[[str], bool], upstreams: tuple[str, ...]
    ) -> Icon | None:
        icon: Icon | None = None
        started = time.monotonic()
        try:
            async with self._limit, asyncio.timeout(TOTAL_SECONDS):
                started = time.monotonic()  # waiting for a free slot is not a slow answer
                extra = {"upstreams": upstreams} if upstreams else {}
                icon = await self._fetcher(domain, allow_private, **extra)
        except Exception:  # noqa: BLE001 - een pictogram is nooit belangrijk genoeg voor een 500
            log.debug("Fetching icon for %s failed", domain, exc_info=True)
        finally:
            self._note(icon, time.monotonic() - started)
            self._inflight.pop(domain, None)
            self._entries.pop(domain, None)
            self._misses.pop(domain, None)
            store = self._entries if icon else self._misses
            store[domain] = (time.monotonic() + (CACHE_SECONDS if icon else MISS_SECONDS), icon)
            while len(store) > self._max:
                store.popitem(last=False)
        return icon

    async def lookup(
        self,
        domain: str,
        allow_private: Callable[[str], bool],
        upstreams: tuple[str, ...] = (),
        wait: float | None = None,
    ) -> tuple[Icon | None, bool]:
        """(icon or None, done). ``done`` is False when the fetch took longer than ``wait`` seconds;
        it goes on in the background."""
        for store in (self._entries, self._misses):
            hit = store.get(domain)
            if hit is not None and hit[0] > time.monotonic():
                store.move_to_end(domain)
                return hit[1], True
        task = self._inflight.get(domain)
        if task is None and self.paused:
            return None, True
        if task is None:
            task = asyncio.create_task(self._fetch(domain, allow_private, upstreams))
            self._inflight[domain] = task
        try:
            return await asyncio.wait_for(asyncio.shield(task), wait), True
        except TimeoutError:
            return None, False

    async def get(
        self, domain: str, allow_private: Callable[[str], bool], upstreams: tuple[str, ...] = ()
    ) -> Icon | None:
        icon, _done = await self.lookup(domain, allow_private, upstreams)
        return icon


# Ook gebruikt door de RSS-feeds in Links (link_feeds.py, backlog 193): dezelfde beveiligde fetch.
PinnedTransport = _PinnedTransport
get_limited = _get_limited
