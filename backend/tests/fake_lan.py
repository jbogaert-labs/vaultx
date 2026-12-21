"""Test sites on 127.0.0.1 that look like a LAN address to VaultX.

VaultX never fetches from loopback (security review VX-02), so the test servers are announced under a
private address and the connection itself is redirected to 127.0.0.1 underneath the address check."""

from __future__ import annotations

import httpcore

from app.services import icons

LAN_IP = "192.168.1.77"


class _ToLoopback(httpcore.AnyIOBackend):
    def __init__(self, ports: dict[int, int]) -> None:
        super().__init__()
        self._ports = ports

    async def connect_tcp(self, host, port, *args, **kwargs):  # type: ignore[override]
        if host == LAN_IP:
            host, port = "127.0.0.1", self._ports.get(port, port)
        return await super().connect_tcp(host, port, *args, **kwargs)


def route_lan_to_loopback(monkeypatch, ports: dict[int, int] | None = None) -> None:
    """``ports``: the port the address check sees -> the port the test server listens on."""
    orig = icons._PinnedBackend.__init__

    def init(self, allow_private):
        orig(self, allow_private)
        self._inner = _ToLoopback(ports or {})

    monkeypatch.setattr(icons._PinnedBackend, "__init__", init)
