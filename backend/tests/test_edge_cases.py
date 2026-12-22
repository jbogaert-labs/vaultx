"""Randgevallen die elk een keer fout gingen: één test per geval."""

from __future__ import annotations

import asyncio
import json
import subprocess
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, text

from app.core import i18n
from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.core.errors import VaultXError
from app.models import (
    BrowserProfileVersion,
    ConfigExport,
    LdapSetup,
    VaultCipher,
    VaultxNode,
)
from app.services import about, backup_verify, crash_reports, nodes, sso_live, verloop
from app.services.browser_extensions import MAX_BYTES as XPI_MAX
from app.services.link_opml import MAX_OPML_BYTES
from app.services.oidc import OIDCError, OIDCProvider
from app.services.vault_auth_requests import check_key
from tests.soft_webauthn import SoftKey
from tests.test_identity_link import _flow
from tests.test_ldap_mfa import _provider
from tests.test_ldap_outpost import _setup as ldap_setup
from tests.test_password_login import PW, create, pw_login
from tests.test_vault import bearer, enroll
from tests.test_vault_org_attachments import _blob
from tests.test_vault_org_ciphers import _item, _setup
from tests.test_vault_orgs import _enc
from tests.test_verloop import _authentik_like_alex, _factory
from tests.test_webauthn import VAULT, add_login_key, add_vault_key

NGINX_LIMIT = 1024 * 1024


async def test_forward_auth_app_is_checked_on_its_own_address():
    """Authentik bewaart external_host met https:// ervoor."""
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(200)

    for host in ("http://pve.lan:8006", "pve.lan"):
        app = sso_live.LiveApp(
            slug="pve",
            name="PVE",
            kind="proxy",
            pk="1",
            launch_url=None,
            provider_pk=None,
            external_host=host,
        )
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            res = await sso_live.check_app(app, "", http)
        assert any(c["code"] == "app_ok" for c in res["checks"]), res
    assert [u.rstrip("/") for u in seen] == ["http://pve.lan:8006", "https://pve.lan"]


async def test_mfa_can_be_required_again_after_a_failed_cleanup(admin, fake_authentik, fake_ldap):
    _, base, _ = await ldap_setup(admin, fake_authentik, fake_ldap)
    assert (await admin.post_json(f"{base}/mfa", {})).status_code == 200
    fake_authentik.fail["DELETE /flows/instances/"] = (500, {"detail": "kapot"})
    r = await admin.post_json(f"{base}/mfa/relax", {})
    assert r.status_code == 200, r.text
    assert "vaultx-ldap-mfa-thuis" in fake_authentik.flows  # bleef staan
    async with get_sessionmaker()() as db:
        assert (await db.scalar(select(LdapSetup))).mfa_objects
    del fake_authentik.fail["DELETE /flows/instances/"]
    r = await admin.post_json(f"{base}/mfa", {})
    assert r.status_code == 200, r.text
    flow = fake_authentik.flows["vaultx-ldap-mfa-thuis"]
    assert _provider(fake_authentik)["authorization_flow"] == flow


def test_browser_errors_with_the_same_react_tail_stay_apart():
    tail = "\n".join(f"    at react{i} (vendor.js:1:{i})" for i in range(8))
    a = f"TypeError: a\n    at Notes (Notes.tsx:1:1)\n{tail}"
    b = f"TypeError: b\n    at Links (Links.tsx:1:1)\n{tail}"
    assert crash_reports.fingerprint("browser", "TypeError", "/", a) != crash_reports.fingerprint(
        "browser", "TypeError", "/", b
    )


async def test_filling_a_shared_item_counts(admin, make_client):
    org, key, cols, _, (bob, _, bob_bw) = await _setup(admin, make_client)
    body = {"cipher": _item(key, "pve", org["id"]), "collectionIds": [cols["Servers"]]}
    iid = (await bob.post("/api/ciphers/create", json=body, headers=bob_bw)).json()["id"]
    event = {"item_id": iid, "host": "pve.lan", "kind": "fill"}
    r = await bob.post("/api/vaultx/fill-events", json={"events": [event]}, headers=bob_bw)
    assert r.json() == {"saved": 1}
    # Wie de gedeelde kluis niet ziet, kan er niets voor melden.
    eve = await make_client()
    eve_bw = await bearer(eve, await enroll(eve, "eve"))
    r = await eve.post("/api/vaultx/fill-events", json={"events": [event]}, headers=eve_bw)
    assert r.json() == {"saved": 0}


def test_dump_time_is_read_in_utc(tmp_path, monkeypatch):
    dump = tmp_path / "x.dump"
    dump.write_bytes(b"PGDMP")
    seen: dict = {}

    def run(cmd, **kw):
        seen.update(kw.get("env") or {})
        out = "; Archive created at 2026-12-22 03:15:00 UTC\n"
        return subprocess.CompletedProcess(cmd, 0, out, "")

    monkeypatch.setattr(backup_verify.subprocess, "run", run)
    created, _ = backup_verify.read_archive(dump)
    assert seen["TZ"] == "UTC" and created == datetime(2026, 12, 22, 3, 15, tzinfo=UTC)


async def test_kdf_label_follows_the_language(admin, make_client):
    await enroll(await make_client(), "jordan")
    for code, want in (("nl", "PBKDF2, 600.000 iteraties"), ("en", "PBKDF2, 600,000 iterations")):
        r = await admin.get("/api/v1/admin/vaults", headers={"X-VaultX-Locale": code})
        assert want in [i["kdf"] for i in r.json()["items"]], r.text


async def test_a_stopped_container_leaves_the_node_list(monkeypatch):
    now = datetime.now(UTC)
    for name, stays in (("0123456789ab", False), ("vaultx-1", True)):
        async with get_sessionmaker()() as db:
            await nodes.beat(db, name=name, sha="a" * 40, started_at=now, now=now)
            await db.commit()
        monkeypatch.setattr(nodes, "node_name", lambda name=name: name)
        await nodes.stop_heartbeat(asyncio.create_task(asyncio.sleep(60)))
        async with get_sessionmaker()() as db:
            assert (await db.get(VaultxNode, name) is not None) is stays


async def test_release_check_is_shared_between_nodes(admin, monkeypatch):
    monkeypatch.setattr(get_settings(), "releases_url", "https://github.com/org/vaultx")
    about.TRANSPORT = httpx.MockTransport(
        lambda r: httpx.Response(200, json=[] if r.url.path.endswith("/releases") else {"sha": "b" * 40})
    )
    try:
        r = await admin.get("/api/v1/about/releases", params={"vernieuwen": "true"})
        assert r.json()["status"] == "geen-releases"
        about._cache.clear()  # een andere node weet hier niets van
        r = (await admin.get("/api/v1/about/releases")).json()
        assert r["status"] == "geen-releases" and r["cached"] is True
        # Na een update klopt de vergelijking niet meer.
        monkeypatch.setattr(about, "__version__", "99.9.9")
        assert (await admin.get("/api/v1/about/releases")).json()["status"] == "niet-gecontroleerd"
    finally:
        about.TRANSPORT = None
        about._cache.clear()


async def test_expiry_cache_keeps_the_languages_apart(admin, fake_authentik):
    _authentik_like_alex(fake_authentik)
    texts = {}
    before = i18n.current_locale()
    verloop.reset_cache()
    try:
        for code in ("nl", "en"):
            i18n.set_locale(code, explicit=True)
            out = verloop.Collected()
            await verloop._authentik(get_settings(), out, _factory(fake_authentik), refresh=False)
            texts[code] = [i.detail for i in out.items]
    finally:
        i18n.set_locale(before)
        verloop.reset_cache()
    assert texts["nl"] and texts["nl"] != texts["en"]


def test_uploads_in_json_fit_the_nginx_limit():
    """nginx laat 1 MB per verzoek toe: de eigen melding moet eerst komen, niet een kale 413."""
    assert (XPI_MAX + 2) // 3 * 4 + 200 < NGINX_LIMIT
    assert MAX_OPML_BYTES * 1.2 < NGINX_LIMIT


async def test_interrupted_nightly_export_runs_again_the_same_day(clean_db):
    from app.services.config_export import claim_nightly

    now = datetime.now().astimezone().replace(hour=12)
    async with get_sessionmaker()() as db:
        db.add(
            ConfigExport(
                trigger="nightly",
                status="running",
                summary={},
                errors=[],
                data={},
                created_at=now - timedelta(hours=2),
            )
        )
        await db.commit()
    async with get_sessionmaker()() as db:
        assert await claim_nightly(db, get_settings(), now) is not None
    async with get_sessionmaker()() as db:
        rows = (await db.scalars(select(ConfigExport).order_by(ConfigExport.created_at))).all()
        assert sorted(r.status for r in rows) == ["failed", "running"]


async def test_favourite_waits_for_the_account_without_holding_the_item(make_client):
    """Eerst het slot op het account, dan het item: andersom wachten twee wijzigingen op elkaar."""
    c = await make_client()
    account = await enroll(c, "jordan")
    bw = await bearer(c, account)
    item = (await c.post("/api/ciphers", json=_item(account.user_key, "x", None), headers=bw)).json()
    body = {"folderId": None, "favorite": True}
    async with get_sessionmaker()() as db:
        await db.execute(text("SELECT 1 FROM vault_accounts FOR UPDATE"))
        task = asyncio.create_task(c.put(f"/api/ciphers/{item['id']}/partial", json=body, headers=bw))
        await asyncio.sleep(0.5)
        assert not task.done()
        await db.execute(select(VaultCipher.id).with_for_update(nowait=True))
        await db.rollback()
    assert (await task).status_code == 200


@pytest.mark.parametrize("action", ["trash", "delete"])
async def test_removing_several_items_is_all_or_nothing(admin, make_client, action):
    org, key, cols, (olga, olga_bw), (bob, bob_acc, bob_bw) = await _setup(admin, make_client)
    own = (await bob.post("/api/ciphers", json=_item(key, "eigen", None), headers=bob_bw)).json()["id"]
    body = {"cipher": _item(key, "gedeeld", org["id"]), "collectionIds": [cols["Docs"]]}
    shared = (await olga.post("/api/ciphers/create", json=body, headers=olga_bw)).json()["id"]
    method = {"trash": "PUT", "delete": "POST"}[action]
    r = await bob.request(method, "/api/ciphers/delete", json={"ids": [own, shared]}, headers=bob_bw)
    assert r.status_code == 403, r.text
    kept = (await bob.get(f"/api/ciphers/{own}", headers=bob_bw)).json()
    assert kept["deletedDate"] is None

    # Omgekeerd: het gedeelde item mag wel weg, maar het andere bestaat niet meer.
    body = {"cipher": _item(key, "gedeeld", org["id"]), "collectionIds": [cols["Servers"]]}
    shared = (await bob.post("/api/ciphers/create", json=body, headers=bob_bw)).json()["id"]
    ids = [shared, str(uuid.uuid4())]
    r = await bob.request(method, "/api/ciphers/delete", json={"ids": ids}, headers=bob_bw)
    assert r.status_code == 404, r.text
    kept = (await bob.get(f"/api/ciphers/{shared}", headers=bob_bw)).json()
    assert kept["deletedDate"] is None


async def test_attachments_count_towards_the_limits(admin, make_client, monkeypatch):
    """Delen telt mee voor de gedeelde kluis; een bestand via Send telt mee voor je eigen grens."""
    org, key, cols, _, (bob, acc, bw) = await _setup(admin, make_client)
    pid = (await bob.post("/api/ciphers", json=_item(acc.user_key, "nas", None), headers=bw)).json()["id"]
    blob = _blob(acc.user_key, b"x" * 700_000)
    body = {"fileName": acc.enc("b.tar"), "key": acc.enc("k" * 64), "fileSize": len(blob)}
    aid = (await bob.post(f"/api/ciphers/{pid}/attachment/v2", json=body, headers=bw)).json()["attachmentId"]
    files = {"data": ("x", blob, "application/octet-stream")}
    r = await bob.post(f"/api/ciphers/{pid}/attachment/{aid}", files=files, headers=bw)
    assert r.status_code == 200, r.text
    rev = (await bob.get(f"/api/ciphers/{pid}", headers=bw)).json()["revisionDate"]
    shared = _item(key, "nas", org["id"], lastKnownRevisionDate=rev)
    shared["attachments2"] = {aid: {"fileName": _enc(key, "b.tar"), "key": _enc(key, "n" * 64)}}
    share = {"cipher": shared, "collectionIds": [cols["Servers"]]}
    monkeypatch.setattr(get_settings(), "vault_attachment_storage_mb", 0)
    r = await bob.put(f"/api/ciphers/{pid}/share", json=share, headers=bw)
    assert r.status_code == 400 and "gedeelde kluis" in r.text, r.text
    monkeypatch.setattr(get_settings(), "vault_attachment_storage_mb", 1)
    assert (await bob.put(f"/api/ciphers/{pid}/share", json=share, headers=bw)).status_code == 200

    from tests.test_vault_send_files import _enc_file, _file_body, _upload

    data = _enc_file(700_000)
    up = (await bob.post("/api/sends/file/v2", json=_file_body(len(data)), headers=bw)).json()
    assert (await _upload(bob, bw, up["url"], data)).status_code == 200
    other = (await bob.post("/api/ciphers", json=_item(acc.user_key, "x", None), headers=bw)).json()["id"]
    r = await bob.post(f"/api/ciphers/{other}/attachment/v2", json=body, headers=bw)
    assert r.status_code == 400, r.text


async def test_html_from_the_identity_provider_is_a_clear_error():
    html = httpx.MockTransport(lambda r: httpx.Response(200, text="<html>maintenance</html>"))
    async with httpx.AsyncClient(transport=html) as http:
        with pytest.raises(OIDCError):
            await OIDCProvider(get_settings(), http).metadata()


async def test_two_keys_can_answer_at_the_same_time(make_client):
    from app.services.webauthn import SCOPE_VAULT, WebAuthnService

    c = await make_client()
    account = await enroll(c, "jordan")
    first, second = SoftKey(), SoftKey()
    await add_vault_key(c, account, first)
    options = (await c.post_json(f"{VAULT}/2fa/challenge", {})).json()["options"]
    await add_vault_key(c, account, second, name="Reserve", proof={"security_key": first.get(options)})
    older = (await c.post_json(f"{VAULT}/2fa/challenge", {})).json()["options"]
    await asyncio.sleep(0.01)
    newer = (await c.post_json(f"{VAULT}/2fa/challenge", {})).json()["options"]
    uid = uuid.UUID((await c.get("/api/v1/me")).json()["id"])
    for answer in (second.get(newer), first.get(older)):  # de oudste vraag komt als laatste binnen
        async with get_sessionmaker()() as db:
            await WebAuthnService(db, get_settings()).verify(uid, SCOPE_VAULT, answer)
            await db.commit()


def test_login_request_key_with_bad_padding_is_refused():
    with pytest.raises(VaultXError):
        check_key("4.A", "MIIB")


async def test_vault_reset_also_removes_the_browser_profile(make_client):
    c = await make_client()
    bw = await bearer(c, await enroll(c, "jordan"))
    body = {"data": "2.aXY=|Y3Q=|bWFj", "base_revision": 0}
    r = await c.put("/api/vaultx/profile/instellingen", json=body, headers=bw)
    assert r.status_code == 200, r.text
    assert (await c.post_json("/api/v1/me/vault/reset", {})).status_code == 204
    async with get_sessionmaker()() as db:
        assert (await db.scalars(select(BrowserProfileVersion))).all() == []


async def test_wrong_code_is_named_a_code(admin, make_client):
    await create(admin)
    c = await make_client()
    await pw_login(c, "carol")
    await add_login_key(c, SoftKey())
    [key] = (await c.get("/api/v1/me/security-keys")).json()["keys"]
    url = f"/api/v1/me/security-keys/{key['id']}/remove"
    r = await c.post_json(url, {"password": PW, "code": "000000"})
    assert r.status_code == 422 and "De code klopt niet" in r.text
    r = await c.post_json(url, {"password": PW, "recovery_code": "xxxx-xxxx"})
    assert r.status_code == 422 and "herstelcode" in r.text


async def test_percent_and_underscore_are_plain_text_in_a_search(admin):
    await create(admin, username="a_b", email="a_b@example.com")
    await create(admin, username="axb", email="axb@example.com")
    r = await admin.get("/api/v1/users", params={"q": "a_b"})
    assert [u["email"] for u in r.json()["items"]] == ["a_b@example.com"], r.text
    r = await admin.get("/api/v1/users", params={"q": "%"})
    assert r.json()["items"] == []


async def test_linked_notice_comes_before_the_fragment(make_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "oidc_new_accounts", True)
    c = await make_client()
    await _flow(c, "jordan", email="jordan@example.com")
    r = await _flow(c, "akadmin", email="admin@example.org", link="1", next="/vault#items")
    assert r.headers["location"].endswith("/vault?gekoppeld=1#items"), r.headers["location"]


async def test_every_note_route_is_closed_when_the_vault_is_off(make_client, monkeypatch):
    c = await make_client()
    await c.login("jordan")
    monkeypatch.setattr(get_settings(), "vault_enabled", False)
    some = uuid.uuid4()
    for method, path in (("GET", ""), ("GET", "/changes"), ("DELETE", f"/{some}"), ("GET", "/files")):
        r = await c.request(method, f"/api/v1/me/notes{path}", headers=c.mutating_headers())
        assert r.status_code == 404 and "kluis is uitgeschakeld" in json.dumps(r.json()), (
            method,
            path,
            r.text,
        )


async def test_failed_sign_ins_count_for_every_node_together(make_client):
    """Elke node telt in de database: een andere node (een nieuw object) ziet dezelfde stand."""
    from app.services.login_attempts import SharedAttempts

    async with get_sessionmaker()() as db:
        for _ in range(3):
            await SharedAttempts("t").fail(db, ["ip:a", "u:x"])
    async with get_sessionmaker()() as db:
        other = SharedAttempts("t")
        assert await other.blocked(db, ["ip:a"], 3, 60) and not await other.blocked(db, ["ip:a"], 4, 60)
        assert not await SharedAttempts("u").blocked(db, ["ip:a"], 1, 60)
        await db.execute(text("UPDATE failed_attempts SET at = at - interval '2 minutes'"))
        assert not await other.blocked(db, ["ip:a"], 1, 60)
        await db.execute(text("UPDATE failed_attempts SET at = at + interval '2 minutes'"))
        await other.clear(db, ["ip:a"])
        assert not await other.blocked(db, ["ip:a"], 1, 60) and await other.blocked(db, ["u:x"], 3, 60)


async def test_wrong_vault_passwords_from_one_address_are_blocked(make_client, monkeypatch):
    from app.api.bitwarden import identity
    from tests.test_vault import token

    monkeypatch.setattr(identity, "IDENTITY_IP_LIMIT", 3)
    c = await make_client()
    account = await enroll(c, "jordan")
    for i in range(3):
        assert (await token(c, f"wie{i}@example.com", "fout", "toestel")).status_code == 400
    r = await token(c, account.email, account.password_hash, "toestel")
    assert r.status_code == 429 or "Te veel" in r.text, r.text
