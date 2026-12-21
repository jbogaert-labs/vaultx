"""Security review VX-03: the Host header alone never makes a request count as the home network."""

from __future__ import annotations

from types import SimpleNamespace

from starlette.requests import Request

from app.core.network import is_external


def _request(host: str, client: str, xff: str | None = None) -> Request:
    headers = [(b"host", host.encode())]
    if xff:
        headers.append((b"x-forwarded-for", xff.encode()))
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": headers,
        "client": (client, 50000),
        "server": ("vaultx", 80),
        "scheme": "http",
        "query_string": b"",
    }
    return Request(scope)


LAN = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "::1/128"]


def _settings(proxies: list[str] | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        trusted_proxies=proxies or [], lan_networks=LAN, trust_cloudflare=True, cloudflare_ranges=[]
    )


def test_lan_host_from_a_public_client_is_outside():
    for host in ("vaultx", "192.168.1.160", "localhost", "vaultx.lan"):
        assert is_external(_request(host, "203.0.113.9"), _settings()), host


def test_lan_host_from_a_lan_client_is_home():
    for client in ("192.168.1.23", "10.0.0.23", "127.0.0.1"):
        assert not is_external(_request("192.168.1.160", client), _settings()), client


def test_public_host_from_a_lan_client_still_needs_trusted_proxies():
    assert is_external(_request("vaultx.example.com", "192.168.1.23"), _settings())


def test_behind_a_trusted_proxy_the_forwarded_client_decides():
    proxy = "192.168.1.10"
    home = _request("192.168.1.160", proxy, xff="192.168.1.23")
    away = _request("192.168.1.160", proxy, xff="203.0.113.9")
    assert not is_external(home, _settings([proxy]))
    assert is_external(away, _settings([proxy]))
    # The proxy itself without a client behind it: outside.
    assert is_external(_request("192.168.1.160", proxy), _settings([proxy]))
