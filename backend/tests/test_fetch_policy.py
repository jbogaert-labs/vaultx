"""Security review VX-02: what server-side fetches (icons, Links) may reach."""

from __future__ import annotations

import contextlib
from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import UUID

import pytest

from app.core.db import get_sessionmaker
from app.models import User
from app.services import icons
from app.services.icons import BlockedAddress, FetchPolicy, icon_policy, never_allowed
from app.services.link_archive import FetchedPage, LinkArchiver

NEVER = (
    "127.0.0.1",
    "127.1.2.3",
    "::1",
    "0.0.0.0",
    "169.254.169.254",
    "::ffff:127.0.0.1",
    "fe80::1",
    "64:ff9b::7f00:1",
    "fd00:ec2::254",
    "224.0.0.1",
)


def test_loopback_link_local_and_metadata_are_never_allowed():
    for ip in NEVER:
        assert never_allowed(ip), ip
        assert not icons.is_public(ip), ip
    for ip in ("192.168.1.10", "10.0.0.5", "172.16.0.1", "93.184.216.34"):
        assert not never_allowed(ip), ip


@pytest.mark.parametrize("ip", NEVER)
async def test_even_an_administrator_policy_cannot_reach_them(monkeypatch, ip):
    async def fake_resolve(host: str, port: int) -> list[str]:
        return [ip]

    monkeypatch.setattr(icons, "resolve", fake_resolve)
    backend = icons._PinnedBackend(FetchPolicy(lan=True))
    with pytest.raises(BlockedAddress):
        await backend.connect_tcp("intern.example", 80)


async def test_private_targets_are_exact_host_and_port(monkeypatch):
    async def fake_resolve(host: str, port: int) -> list[str]:
        return ["192.168.1.20"]

    monkeypatch.setattr(icons, "resolve", fake_resolve)
    policy = FetchPolicy([("nas.lab.be", 443)])
    backend = icons._PinnedBackend(policy)
    for host, port in (("nas.lab.be", 9000), ("other.lab.be", 443)):
        with pytest.raises(BlockedAddress):
            await backend.connect_tcp(host, port)
    assert policy.allows("NAS.lab.be", 443) and policy("nas.lab.be") and not policy("other.lab.be")


def test_icon_policy_is_scoped_to_the_requested_domain():
    known = {
        "nas.lab.be": ("https://192.168.1.20:5001/",),
        "cam.lab.be": ("http://192.168.1.30:9000/",),
    }
    nas = icon_policy("nas.lab.be", known)
    assert nas.allows("nas.lab.be", 443) and nas.allows("nas.lab.be", 80)
    assert nas.allows("192.168.1.20", 5001)
    assert not nas.allows("192.168.1.20", 22), "another port of the same upstream"
    assert not nas.allows("cam.lab.be", 443) and not nas.allows("192.168.1.30", 9000), "another app"
    assert not icon_policy("x.attacker.example", known).allows("cam.lab.be", 443)


async def test_catalogue_url_may_not_point_at_vaultx_itself(admin):
    org = (await admin.post_json("/api/v1/organizations", {"slug": "fp", "name": "FP"})).json()
    base = f"/api/v1/organizations/{org['id']}/applications"
    for url in ("http://127.0.0.1:8000", "http://localhost/", "http://[::1]/", "http://169.254.169.254/"):
        r = await admin.post_json(base, {"name": "x", "url": url})
        assert r.status_code == 422, (url, r.text)
    r = await admin.post_json(base, {"name": "NAS", "url": "https://192.168.1.20:5001"})
    assert r.status_code == 201, r.text


async def test_link_added_by_a_member_is_fetched_with_the_lesser_rights(admin, make_client):
    seen = []

    async def fetcher(url, allow):
        seen.append(allow)
        return FetchedPage(
            url=url,
            body=b"<html><title>x</title><p>hello</p></html>",
            content_type="text/html",
            truncated=False,
        )

    member_client = await make_client()
    await member_client.login("bob")
    admin_id = UUID((await admin.get("/api/v1/me")).json()["id"])
    member_id = UUID((await member_client.get("/api/v1/me")).json()["id"])
    async with get_sessionmaker()() as db:
        owner = await db.get(User, admin_id)
        member = await db.get(User, member_id)
        assert owner.is_admin and not member.is_admin
        archiver = LinkArchiver(db, fetcher)
        cases = (
            (SimpleNamespace(url="http://192.168.1.50/", url_set_by=None), None),
            (SimpleNamespace(url="http://192.168.1.50/", url_set_by=None), member),
            # A member changed the address of the admin's link.
            (SimpleNamespace(url="http://192.168.1.50/", url_set_by=member_id), None),
        )
        for link, requested_by in cases:
            with contextlib.suppress(Exception):  # only the policy matters here
                await archiver.capture(link, owner, datetime.now(UTC), requested_by)
    own, shared, changed = seen
    assert own.lan is True, "the administrator's own link may reach the LAN"
    assert shared.lan is False and not shared("192.168.1.50"), "a member's link may not"
    assert changed.lan is False and not changed("192.168.1.50"), "nor an address a member set"
