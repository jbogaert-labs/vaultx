"""App secrets (plugin app-geheimen): secrets per app and environment, read by machines with a token.

The tests play the browser of the owner and the CLI on a machine with the same keys and formats as
frontend/src/appsecrets/crypto.ts (docs/app-geheimen.md), so a secret really travels encrypted from one to
the other, and the server's answers are opened the way a machine opens them.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import select, update

from app.core.db import get_sessionmaker
from app.models import (
    AppSecretMachine,
    AppSecretMachineKey,
    AppSecretRead,
    AppSecretVersion,
    User,
)
from tests.test_key_rotation import ROT, _private_key, _user_id, commit_body, reenc, stage_all
from tests.test_plugins import _put as put_plugins
from tests.test_vault import enroll

BASE = "/api/v1/me/app-secrets"
PULL = "/api/v1/app-secrets/pull"
PLUGIN = "app-geheimen"
INFO = "vaultx/app-secrets/v1/"
VECTORS = Path(__file__).resolve().parents[2] / "frontend" / "src" / "appsecrets" / "vectors.json"


# ------------------------------------------------------------------ the client side, as in crypto.ts


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hkdf(key: bytes, info: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=(INFO + info).encode()).derive(key)


def seal(key: bytes, plain: bytes, aad: str) -> str:
    nonce = os.urandom(12)
    return f"v1.{b64u(nonce)}.{b64u(AESGCM(key).encrypt(nonce, plain, aad.encode()))}"


def unseal(key: bytes, sealed: str, aad: str) -> bytes:
    version, nonce, ct = sealed.split(".")
    assert version == "v1"
    return AESGCM(key).decrypt(unb64u(nonce), unb64u(ct), aad.encode())


@dataclass
class Machine:
    """What the browser knows when it creates a machine, and what the machine knows from its token."""

    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    secret: bytes = field(default_factory=lambda: os.urandom(32))

    @property
    def auth_key(self) -> str:
        return b64u(hkdf(self.secret, f"machine/auth:{self.id}"))

    @property
    def wrap_key(self) -> bytes:
        return hkdf(self.secret, f"machine/wrap:{self.id}")

    @property
    def token(self) -> str:
        return f"vxm_{b64u(uuid.UUID(self.id).bytes)}_{b64u(self.secret)}"

    @property
    def login(self) -> dict[str, str]:
        return {"Authorization": f"Bearer vxma_{b64u(uuid.UUID(self.id).bytes)}_{self.auth_key}"}

    def wrap(self, secret_id: str, version_id: str, value_key: bytes) -> str:
        return seal(self.wrap_key, value_key, f"mk:{self.id}:{secret_id}:{version_id}")

    def open(self, answer: dict, which: str = "current") -> dict[str, str]:
        """The names and values in a pull answer, as the CLI opens them."""
        out = {}
        for s in answer["secrets"]:
            v = s[which]
            if v is None:
                continue
            key = unseal(self.wrap_key, v["key_wrapped"], f"mk:{self.id}:{s['id']}:{v['id']}")
            doc = json.loads(unseal(key, v["value_enc"], f"value:{s['id']}:{v['id']}"))
            out[doc["name"]] = doc["value"]
        return out


@dataclass
class Env:
    """An environment in the browser of its owner: the key and what it sealed."""

    id: str
    key: bytes
    keys: dict[str, bytes] = field(default_factory=dict)  # version id -> value key
    names: dict[str, str] = field(default_factory=dict)  # name -> secret id

    @property
    def enc(self) -> bytes:
        return hkdf(self.key, "env/enc")

    def name_hash(self, name: str) -> str:
        return hmac.new(hkdf(self.key, "env/index"), name.encode(), hashlib.sha256).hexdigest()

    def version(self, secret_id: str, name: str, value: str, machines: list[Machine]) -> dict:
        vid, key = str(uuid.uuid4()), os.urandom(32)
        self.keys[vid] = key
        doc = json.dumps({"name": name, "value": value}).encode()
        return {
            "id": vid,
            "key_enc": seal(self.enc, key, f"vk:{secret_id}:{vid}"),
            "value_enc": seal(key, doc, f"value:{secret_id}:{vid}"),
            "machine_keys": [
                {"machine_id": m.id, "key_wrapped": m.wrap(secret_id, vid, key)} for m in machines
            ],
        }

    def secret(self, name: str, value: str, machines: list[Machine] = ()) -> dict:
        sid = str(uuid.uuid4())
        self.names[name] = sid
        return {
            "id": sid,
            "name_enc": seal(self.enc, name.encode(), f"name:{sid}"),
            "name_hash": self.name_hash(name),
            "version": self.version(sid, name, value, list(machines)),
        }

    def machine(self, m: Machine, name: str, detail: dict, names: list[str] | None = None, **extra) -> dict:
        """The body to create a machine: for all secrets, or for the ones named."""
        chosen = [self.names[n] for n in names] if names is not None else None
        keys = []
        for s in detail["secret_list"]:
            if chosen is not None and s["id"] not in chosen:
                continue
            for v in (s["current"], s["previous"]):
                if v is not None:
                    keys.append(
                        {"version_id": v["id"], "key_wrapped": m.wrap(s["id"], v["id"], self.keys[v["id"]])}
                    )
        return {
            "id": m.id,
            "name": name,
            "auth_key": m.auth_key,
            "wrap_key_enc": seal(self.enc, m.wrap_key, f"machine:{m.id}"),
            "all_secrets": chosen is None,
            "secret_ids": chosen or [],
            "keys": keys,
            **extra,
        }


async def setup(make_client, admin, sub: str = "jordan"):
    """A user with a vault, the plugin on, one app with one environment."""
    assert (await put_plugins(admin, {PLUGIN: True})).status_code == 200
    c = await make_client()
    account = await enroll(c, sub)
    app = (await c.post_json(f"{BASE}/apps", {"name": "nextcloud"})).json()
    key = os.urandom(32)
    r = await c.post_json(
        f"{BASE}/apps/{app['id']}/environments", {"name": "production", "key_enc": account.enc_bytes(key)}
    )
    assert r.status_code == 201, r.text
    return c, account, app, Env(r.json()["id"], key)


async def detail(c, env: Env) -> dict:
    r = await c.get(f"{BASE}/environments/{env.id}")
    assert r.status_code == 200, r.text
    return r.json()


async def add(c, env: Env, secrets: list[dict], **extra) -> httpx.Response:
    return await c.post_json(f"{BASE}/environments/{env.id}/secrets", {"secrets": secrets, **extra})


async def add_machine(c, env: Env, name: str = "web-01", names: list[str] | None = None, **extra) -> Machine:
    m = Machine()
    r = await c.post_json(
        f"{BASE}/environments/{env.id}/machines", env.machine(m, name, await detail(c, env), names, **extra)
    )
    assert r.status_code == 201, r.text
    return m


def from_ip(app, ip: str) -> httpx.AsyncClient:
    """A machine at this address (no session, no cookies)."""
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app, client=(ip, 40000)), base_url="http://testserver"
    )


async def audit_actions(admin, prefix: str = "app_secrets") -> list[tuple[str, str]]:
    r = await admin.get("/api/v1/audit", params={"action": prefix, "limit": 200})
    return [(e["action"], e["outcome"]) for e in reversed(r.json()["items"])]


# ------------------------------------------------------------------------------------------ tests


async def test_off_by_default_and_404_when_off(make_client, admin, app):
    c = await make_client()
    await enroll(c, "jordan")
    assert (await c.get(BASE)).status_code == 404
    assert (await c.post_json(f"{BASE}/apps", {"name": "x"})).status_code == 404
    async with from_ip(app, "192.168.1.20") as machine:
        r = await machine.get(PULL, headers=Machine().login)
    # 404 is not one of the refusals: the CLI then starts the app with its copy.
    assert r.status_code == 404 and r.json()["error"] == "not_found"
    assert (await put_plugins(admin, {PLUGIN: True})).status_code == 200
    assert (await c.get(BASE)).json()["apps"] == []


async def test_needs_a_vault(make_client, admin):
    assert (await put_plugins(admin, {PLUGIN: True})).status_code == 200
    c = await make_client()
    await c.login("zonder")
    assert (await c.get(BASE)).status_code == 404
    assert (await c.post_json(f"{BASE}/apps", {"name": "x"})).status_code == 404


async def test_apps_environments_and_isolation(make_client, admin):
    c, account, app, env = await setup(make_client, admin)
    assert (await c.post_json(f"{BASE}/apps", {"name": "nextcloud"})).status_code == 409
    assert (await c.post_json(f"{BASE}/apps", {"name": "  "})).status_code == 422
    dup = {"name": "production", "key_enc": account.enc_bytes(os.urandom(32))}
    assert (await c.post_json(f"{BASE}/apps/{app['id']}/environments", dup)).status_code == 409
    plain = {"name": "staging", "key_enc": "geen versleuteling"}
    assert (await c.post_json(f"{BASE}/apps/{app['id']}/environments", plain)).status_code == 422
    assert (await add(c, env, [env.secret("DB_PASSWORD", "hunter2")])).status_code == 201

    apps = (await c.get(BASE)).json()["apps"]
    assert [a["name"] for a in apps] == ["nextcloud"]
    [listed] = apps[0]["environments"]
    assert listed["name"] == "production" and listed["secrets"] == 1 and listed["machines"] == 0
    assert account.dec is not None and listed["key_enc"].startswith("2.")

    # Somebody else sees nothing and cannot touch anything, whatever id they send.
    other = await make_client()
    await enroll(other, "eve")
    assert (await other.get(BASE)).json()["apps"] == []
    sid = env.names["DB_PASSWORD"]
    for method, path, body in [
        ("GET", f"/environments/{env.id}", None),
        ("GET", f"/environments/{env.id}/reads", None),
        ("PATCH", f"/apps/{app['id']}", {"name": "x"}),
        ("DELETE", f"/apps/{app['id']}", None),
        ("PATCH", f"/environments/{env.id}", {"name": "x"}),
        ("DELETE", f"/environments/{env.id}", None),
        ("POST", f"/environments/{env.id}/secrets", {"secrets": [env.secret("X", "y")]}),
        ("POST", f"/secrets/{sid}/finish", None),
        ("DELETE", f"/secrets/{sid}", None),
        ("POST", f"/environments/{env.id}/machines", env.machine(Machine(), "m", await detail(c, env))),
    ]:
        r = await other.request(method, BASE + path, json=body, headers=other.mutating_headers())
        assert r.status_code == 404, (method, path, r.text)

    assert (await c.patch_json(f"{BASE}/apps/{app['id']}", {"name": "cloud"})).status_code == 204
    assert (await c.patch_json(f"{BASE}/environments/{env.id}", {"name": "prod"})).status_code == 204
    shown = await detail(c, env)
    assert (shown["app_name"], shown["name"]) == ("cloud", "prod")
    assert (await c.delete_(f"{BASE}/environments/{env.id}")).status_code == 204
    assert (await c.delete_(f"{BASE}/apps/{app['id']}")).status_code == 204
    assert (await c.get(BASE)).json()["apps"] == []
    assert [a for a, _ in await audit_actions(admin)] == [
        "app_secrets.app.create",
        "app_secrets.env.create",
        "app_secrets.secret.create",
        "app_secrets.app.rename",
        "app_secrets.env.rename",
        "app_secrets.env.delete",
        "app_secrets.app.delete",
    ]


async def test_secrets_are_ciphertext_only(make_client, admin):
    c, _account, _app, env = await setup(make_client, admin)
    good = env.secret("API_KEY", "s3cr3t")
    for broken in [
        {**good, "name_enc": "API_KEY"},
        {**good, "name_hash": "API_KEY"},
        {**good, "version": {**good["version"], "value_enc": "s3cr3t"}},
        {**good, "version": {**good["version"], "key_enc": good["version"]["value_enc"]}},
        {k: v for k, v in good.items() if k != "id"},
    ]:
        assert (await add(c, env, [broken])).status_code == 422
    assert (await add(c, env, [good])).status_code == 201
    # The same name twice is refused without the server knowing the name; so is the same id.
    assert (await add(c, env, [env.secret("API_KEY", "other")])).status_code == 409
    assert (await add(c, env, [{**env.secret("OTHER", "x"), "id": good["id"]}])).status_code == 409
    twice = env.secret("TWICE", "1")
    assert (await add(c, env, [twice, {**env.secret("TWICE", "2")}])).status_code == 422
    [s] = (await detail(c, env))["secret_list"]
    assert unseal(env.enc, s["name_enc"], f"name:{s['id']}") == b"API_KEY"
    key = unseal(env.enc, s["current"]["key_enc"], f"vk:{s['id']}:{s['current']['id']}")
    doc = json.loads(unseal(key, s["current"]["value_enc"], f"value:{s['id']}:{s['current']['id']}"))
    assert doc == {"name": "API_KEY", "value": "s3cr3t"} and s["previous"] is None


async def test_machine_reads_only_what_it_was_granted(make_client, admin, app):
    c, _account, _app, env = await setup(make_client, admin)
    secrets = [
        env.secret("DB_PASSWORD", "hunter2"),
        env.secret("SMTP_PASSWORD", "mail"),
        env.secret("S3_KEY", "s3"),
    ]
    assert (await add(c, env, secrets)).json() == {"created": 3}
    web = await add_machine(c, env, "web-01", ["DB_PASSWORD", "SMTP_PASSWORD"])
    everything = await add_machine(c, env, "backup", None)

    async with from_ip(app, "192.168.1.20") as machine:
        r = await machine.get(PULL, headers=web.login)
        assert r.status_code == 200, r.text
        assert "no-store" in r.headers["cache-control"]
        answer = r.json()
        assert (answer["app"], answer["environment"], answer["machine"]["name"]) == (
            "nextcloud",
            "production",
            "web-01",
        )
        assert web.open(answer) == {"DB_PASSWORD": "hunter2", "SMTP_PASSWORD": "mail"}
        assert everything.open((await machine.get(PULL, headers=everything.login)).json()) == {
            "DB_PASSWORD": "hunter2",
            "SMTP_PASSWORD": "mail",
            "S3_KEY": "s3",
        }
        # The key of one machine does not open what was sealed for another, whatever the server sends.
        with pytest.raises(InvalidTag):
            everything.open(answer)

        # No token, a wrong login key, the token itself instead of the login key, a session cookie: refused.
        wrong = Machine(id=web.id)
        for headers in [
            {},
            wrong.login,
            {"Authorization": f"Bearer {web.token}"},
            {"Authorization": "Bearer x"},
        ]:
            r = await machine.get(PULL, headers=headers)
            assert r.status_code == 401 and r.json()["error"] == "machine_token_invalid", r.text
        # A machine token opens nothing else.
        assert (await machine.get(BASE, headers=web.login)).status_code == 401
        assert (await machine.get("/api/v1/me", headers=web.login)).status_code == 401
        r = await machine.post(PULL, headers=web.login)
        assert r.status_code == 405

    # What the server stores of a machine opens nothing: no token, no login key, only a hash.
    async with get_sessionmaker()() as db:
        row = await db.get(AppSecretMachine, uuid.UUID(web.id))
        assert row.auth_hash == hashlib.sha256(web.auth_key.encode()).hexdigest()
        assert web.auth_key not in json.dumps([row.wrap_key_enc, row.name])
        granted = await db.scalars(
            select(AppSecretMachineKey.version_id).where(AppSecretMachineKey.machine_id == row.id)
        )
        assert len(list(granted)) == 2

    shown = {m["name"]: m for m in (await detail(c, env))["machine_list"]}
    assert shown["web-01"]["status"] == "active" and shown["web-01"]["last_ip"] == "192.168.1.20"
    assert sorted(shown["web-01"]["secret_ids"]) == sorted(
        [env.names["DB_PASSWORD"], env.names["SMTP_PASSWORD"]]
    )
    assert shown["web-01"]["last_versions"] == {env.names["DB_PASSWORD"]: 1, env.names["SMTP_PASSWORD"]: 1}
    assert shown["backup"]["all_secrets"] is True and shown["backup"]["secret_ids"] == []
    # The browser gets the unwrap key back, sealed with the environment key, to grant a secret later.
    assert unseal(env.enc, shown["web-01"]["wrap_key_enc"], f"machine:{web.id}") == web.wrap_key


async def test_a_new_secret_needs_a_key_for_every_machine_that_reads_everything(make_client, admin, app):
    c, _account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("A", "1")])).status_code == 201
    everything = await add_machine(c, env, "backup", None)
    chosen = await add_machine(c, env, "web-01", ["A"])

    # Without the key for "backup" (another tab created it in the meantime): nothing is stored.
    r = await add(c, env, [env.secret("B", "2")])
    assert r.status_code == 409 and r.json()["error"] == "app_secrets_changed", r.text
    r = await add(c, env, [env.secret("B", "2", [everything, chosen])])
    assert r.status_code == 409
    assert (await add(c, env, [env.secret("B", "2", [everything])])).status_code == 201
    assert len((await detail(c, env))["secret_list"]) == 2

    async with from_ip(app, "192.168.1.20") as machine:
        assert everything.open((await machine.get(PULL, headers=everything.login)).json()) == {
            "A": "1",
            "B": "2",
        }
        assert chosen.open((await machine.get(PULL, headers=chosen.login)).json()) == {"A": "1"}

    # Creating a machine with too few or foreign keys fails as well.
    m = Machine()
    body = env.machine(m, "half", await detail(c, env))
    r = await c.post_json(f"{BASE}/environments/{env.id}/machines", {**body, "keys": body["keys"][:1]})
    assert r.status_code == 409 and r.json()["error"] == "app_secrets_changed"
    foreign = {**body, "all_secrets": False, "secret_ids": [str(uuid.uuid4())], "keys": []}
    assert (await c.post_json(f"{BASE}/environments/{env.id}/machines", foreign)).status_code == 409


async def test_replace_keeps_old_and_new_and_shows_who_is_behind(make_client, admin, app):
    c, _account, _app, env = await setup(make_client, admin)
    assert (
        await add(c, env, [env.secret("DB_PASSWORD", "old"), env.secret("OTHER", "x")])
    ).status_code == 201
    web = await add_machine(c, env, "web-01", None)
    worker = await add_machine(c, env, "worker", ["DB_PASSWORD"])
    sid = env.names["DB_PASSWORD"]
    async with from_ip(app, "192.168.1.20") as machine:
        assert web.open((await machine.get(PULL, headers=web.login)).json())["DB_PASSWORD"] == "old"
        assert worker.open((await machine.get(PULL, headers=worker.login)).json()) == {"DB_PASSWORD": "old"}

        # Replacing asks for the new key for both machines.
        only_one = env.version(sid, "DB_PASSWORD", "new", [web])
        r = await c.post_json(f"{BASE}/secrets/{sid}/versions", only_one)
        assert r.status_code == 409 and r.json()["error"] == "app_secrets_changed"
        new = env.version(sid, "DB_PASSWORD", "new", [web, worker])
        assert (await c.post_json(f"{BASE}/secrets/{sid}/versions", new)).status_code == 204

        [s] = [s for s in (await detail(c, env))["secret_list"] if s["id"] == sid]
        assert (s["current"]["version"], s["previous"]["version"]) == (2, 1)
        assert (await c.get(BASE)).json()["apps"][0]["environments"][0]["replacing"] == 1
        # Nobody read the new value yet.
        behind = {m["name"]: m["last_versions"][sid] for m in (await detail(c, env))["machine_list"]}
        assert behind == {"web-01": 1, "worker": 1}

        answer = (await machine.get(PULL, headers=web.login)).json()
        assert web.open(answer)["DB_PASSWORD"] == "new"
        assert web.open(answer, "previous") == {"DB_PASSWORD": "old"}
        behind = {m["name"]: m["last_versions"][sid] for m in (await detail(c, env))["machine_list"]}
        assert behind == {"web-01": 2, "worker": 1}

        # Replacing once more drops the oldest value: only the current and the previous one exist.
        newer = env.version(sid, "DB_PASSWORD", "newer", [web, worker])
        assert (await c.post_json(f"{BASE}/secrets/{sid}/versions", newer)).status_code == 204
        answer = (await machine.get(PULL, headers=worker.login)).json()
        assert worker.open(answer) == {"DB_PASSWORD": "newer"}
        assert worker.open(answer, "previous") == {"DB_PASSWORD": "new"}
        async with get_sessionmaker()() as db:
            kept = await db.scalars(
                select(AppSecretVersion.version).where(AppSecretVersion.secret_id == uuid.UUID(sid))
            )
            assert sorted(kept) == [2, 3]

        # Removing the old value: the audit log says how many machines had not read the new one.
        assert (await c.post_json(f"{BASE}/secrets/{sid}/finish", {})).status_code == 204
        assert (await c.post_json(f"{BASE}/secrets/{sid}/finish", {})).status_code == 204
        answer = (await machine.get(PULL, headers=web.login)).json()
        assert web.open(answer)["DB_PASSWORD"] == "newer" and web.open(answer, "previous") == {}
    r = await admin.get("/api/v1/audit", params={"action": "app_secrets.secret.finish"})
    [entry] = r.json()["items"]
    assert entry["details"]["machines_behind"] == 1 and entry["details"]["version"] == 3
    assert entry["details"]["app"] == "nextcloud" and "DB_PASSWORD" not in json.dumps(entry)


async def test_rename_and_delete_a_secret(make_client, admin, app):
    c, _account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("OLD_NAME", "v"), env.secret("TAKEN", "t")])).status_code == 201
    web = await add_machine(c, env, "web-01", None)
    sid = env.names["OLD_NAME"]
    [s] = [s for s in (await detail(c, env))["secret_list"] if s["id"] == sid]
    vid = s["current"]["id"]

    def renamed(name: str) -> dict:
        doc = json.dumps({"name": name, "value": "v"}).encode()
        return {
            "name_enc": seal(env.enc, name.encode(), f"name:{sid}"),
            "name_hash": env.name_hash(name),
            "values": [{"version_id": vid, "value_enc": seal(env.keys[vid], doc, f"value:{sid}:{vid}")}],
        }

    assert (await c.patch_json(f"{BASE}/secrets/{sid}", renamed("TAKEN"))).status_code == 409
    stale = {
        **renamed("NEW_NAME"),
        "values": [{**renamed("NEW_NAME")["values"][0], "version_id": str(uuid.uuid4())}],
    }
    assert (await c.patch_json(f"{BASE}/secrets/{sid}", stale)).status_code == 409
    assert (await c.patch_json(f"{BASE}/secrets/{sid}", renamed("NEW_NAME"))).status_code == 204
    async with from_ip(app, "192.168.1.20") as machine:
        assert web.open((await machine.get(PULL, headers=web.login)).json()) == {
            "NEW_NAME": "v",
            "TAKEN": "t",
        }
        assert (await c.delete_(f"{BASE}/secrets/{sid}")).status_code == 204
        assert web.open((await machine.get(PULL, headers=web.login)).json()) == {"TAKEN": "t"}


async def test_revoke_expire_and_renew(make_client, admin, app, ntfy_box):
    c, _account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("A", "1")])).status_code == 201
    web = await add_machine(c, env, "web-01", None, expires_in_days=30)
    gone = await add_machine(c, env, "old-box", None)
    too_long = env.machine(Machine(), "forever", await detail(c, env), expires_in_days=3650)
    assert (await c.post_json(f"{BASE}/environments/{env.id}/machines", too_long)).status_code == 422

    async with from_ip(app, "192.168.1.20") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 200
        assert (await machine.get(PULL, headers=gone.login)).status_code == 200

        # Revoked: refused at once, and the server no longer holds a key for that machine.
        assert (await c.post_json(f"{BASE}/machines/{gone.id}/revoke", {})).status_code == 204
        for _ in range(2):
            r = await machine.get(PULL, headers=gone.login)
            assert r.status_code == 401 and r.json()["error"] == "machine_token_revoked"
        async with get_sessionmaker()() as db:
            left = await db.scalars(
                select(AppSecretMachineKey).where(AppSecretMachineKey.machine_id == uuid.UUID(gone.id))
            )
            assert list(left) == []
        assert (await c.patch_json(f"{BASE}/machines/{gone.id}", {"expires_in_days": 30})).status_code == 422
        # A revoked machine needs no key for a new secret.
        assert (await add(c, env, [env.secret("B", "2", [web])])).status_code == 201

        # Expired: refused until renewed; the token itself stays the same.
        async with get_sessionmaker()() as db:
            await db.execute(
                update(AppSecretMachine)
                .where(AppSecretMachine.id == uuid.UUID(web.id))
                .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
            )
            await db.commit()
        r = await machine.get(PULL, headers=web.login)
        assert r.status_code == 401 and r.json()["error"] == "machine_token_expired"
        shown = {m["name"]: m["status"] for m in (await detail(c, env))["machine_list"]}
        assert shown == {"web-01": "expired", "old-box": "revoked"}
        # An expired machine still gets the key of a new secret: renewing must be enough.
        assert (await add(c, env, [env.secret("C", "3", [web])])).status_code == 201
        assert (await c.patch_json(f"{BASE}/machines/{web.id}", {"expires_in_days": 90})).status_code == 204
        assert web.open((await machine.get(PULL, headers=web.login)).json()) == {"A": "1", "B": "2", "C": "3"}

        # The owner deactivated: every machine of that owner is refused.
        async with get_sessionmaker()() as db:
            await db.execute(update(User).where(User.username == "jordan").values(is_active=False))
            await db.commit()
        r = await machine.get(PULL, headers=web.login)
        assert r.status_code == 401 and r.json()["error"] == "machine_token_revoked"
        async with get_sessionmaker()() as db:
            await db.execute(update(User).where(User.username == "jordan").values(is_active=True))
            await db.commit()
        assert (await machine.get(PULL, headers=web.login)).status_code == 200

    await ntfy_box.drain()
    assert ntfy_box.titles() == [
        "Ingetrokken machinetoken gebruikt",
        "Machinetoken verlopen",
        "Ingetrokken machinetoken gebruikt",
    ]
    assert all("web-01" in m["message"] or "old-box" in m["message"] for m in ntfy_box.sent)
    actions = await audit_actions(admin, "app_secrets.machine")
    assert actions.count(("app_secrets.machine.denied", "denied")) == 3  # one per machine and reason a day
    assert ("app_secrets.machine.revoke", "success") in actions
    rows = (await c.get(f"{BASE}/environments/{env.id}/reads", params={"machine_id": gone.id})).json()
    assert [(r["outcome"], r["count"]) for r in rows] == [("revoked", 2), ("ok", 1)]
    assert (await c.delete_(f"{BASE}/machines/{gone.id}")).status_code == 204
    async with get_sessionmaker()() as db:
        left = await db.scalars(select(AppSecretRead).where(AppSecretRead.machine_id == uuid.UUID(gone.id)))
        assert list(left) == []


async def test_a_machine_token_is_in_the_expiry_overview(make_client, admin):
    c, _account, _app, env = await setup(make_client, admin)
    web = await add_machine(c, env, "web-01", None, expires_in_days=20)
    gone = await add_machine(c, env, "old-box", None, expires_in_days=5)
    assert (await c.post_json(f"{BASE}/machines/{gone.id}/revoke", {})).status_code == 204

    items = (await c.get("/api/v1/verloop")).json()["items"]
    assert [(i["kind"], i["name"], i["status"]) for i in items] == [
        ("machinetoken", "web-01 (nextcloud, production)", "binnenkort")
    ]
    assert items[0]["key"] == f"machine-token:{web.id}" and items[0]["days_left"] in (19, 20)
    assert items[0]["link"] == f"/app-geheimen?env={env.id}&tab=machines"
    # Only the owner sees it, and nothing of it is left once the plugin is off.
    theirs = (await admin.get("/api/v1/verloop")).json()["items"]
    assert "machinetoken" not in {i["kind"] for i in theirs}
    assert (await put_plugins(admin, {PLUGIN: False})).status_code == 200
    assert (await c.get("/api/v1/verloop")).json()["items"] == []


async def test_allowed_networks(make_client, admin, app, ntfy_box):
    c, _account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("A", "1")])).status_code == 201
    bad = env.machine(Machine(), "bad", await detail(c, env), allowed_networks=["niet-een-adres"])
    assert (await c.post_json(f"{BASE}/environments/{env.id}/machines", bad)).status_code == 422
    web = await add_machine(
        c, env, "web-01", None, allowed_networks=["192.168.1.20", "10.0.0.0/24", "2001:db8::/32"]
    )
    [shown] = (await detail(c, env))["machine_list"]
    assert shown["allowed_networks"] == ["192.168.1.20/32", "10.0.0.0/24", "2001:db8::/32"]

    for ip, status in [
        ("192.168.1.20", 200),
        ("10.0.0.7", 200),
        ("2001:db8::1", 200),
        ("::ffff:10.0.0.9", 200),
        ("192.168.1.21", 403),
        ("2001:db9::1", 403),
    ]:
        async with from_ip(app, ip) as machine:
            r = await machine.get(PULL, headers=web.login)
            assert r.status_code == status, (ip, r.text)
            if status == 403:
                assert r.json()["error"] == "machine_ip_not_allowed" and "secrets" not in r.json()

    await ntfy_box.drain()
    assert "Machinetoken gebruikt vanaf een IP-adres dat niet mag" in ntfy_box.titles()
    denied = (await admin.get("/api/v1/audit", params={"action": "app_secrets.machine.denied"})).json()[
        "items"
    ]
    assert {e["ip_address"] for e in denied} == {"192.168.1.21", "2001:db9::1"}
    assert all(e["details"]["cause"] == "ip" and e["actor_label"] == "machine:web-01" for e in denied)

    # The machine moved: other networks, the same token.
    r = await c.patch_json(f"{BASE}/machines/{web.id}", {"allowed_networks": ["192.168.1.21"]})
    assert r.status_code == 204
    async with from_ip(app, "192.168.1.21") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 200
    async with from_ip(app, "192.168.1.20") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 403
    assert (await c.patch_json(f"{BASE}/machines/{web.id}", {"allowed_networks": []})).status_code == 204
    async with from_ip(app, "203.0.113.9") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 200


async def test_reads_are_logged_and_a_new_address_is_reported(make_client, admin, app, ntfy_box):
    c, _account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("A", "1"), env.secret("B", "2")])).status_code == 201
    web = await add_machine(c, env, "web-01", None)

    async with from_ip(app, "192.168.1.20") as machine:
        for _ in range(3):
            assert (await machine.get(PULL, headers=web.login, follow_redirects=False)).status_code == 200
    # The first address ever is expected: in the audit log, no notification, nothing to confirm.
    [shown] = (await detail(c, env))["machine_list"]
    assert shown["new_ip"] is None and [k["ip"] for k in shown["known_ips"]] == ["192.168.1.20"]
    await ntfy_box.drain()
    assert ntfy_box.sent == []

    async with from_ip(app, "203.0.113.9") as machine:
        assert (
            await machine.get(PULL, headers={**web.login, "User-Agent": "vaultx-secrets/0.1.0"})
        ).status_code == 200
        assert (await machine.get(PULL, headers=web.login)).status_code == 200
    await ntfy_box.drain()
    [msg] = ntfy_box.sent
    assert msg["title"] == "App-geheimen gelezen vanaf een nieuw IP-adres" and msg["priority"] == 3
    assert "web-01" in msg["message"] and "203.0.113.9" not in msg["message"]
    assert msg["click"] == f"http://testserver/app-geheimen?env={env.id}"
    [shown] = (await detail(c, env))["machine_list"]
    assert shown["new_ip"] == "203.0.113.9" and len(shown["known_ips"]) == 2
    assert (await c.get(BASE)).json()["apps"][0]["environments"][0]["new_ips"] == 1

    rows = (await c.get(f"{BASE}/environments/{env.id}/reads")).json()
    assert [(r["ip"], r["count"], r["outcome"]) for r in rows] == [
        ("203.0.113.9", 2, "ok"),
        ("192.168.1.20", 3, "ok"),
    ]
    assert rows[0]["client"] == "vaultx-secrets/0.1.0"
    assert rows[0]["versions"] == {env.names["A"]: 1, env.names["B"]: 1}

    assert (await c.post_json(f"{BASE}/machines/{web.id}/confirm-ip", {})).status_code == 204
    [shown] = (await detail(c, env))["machine_list"]
    assert shown["new_ip"] is None
    # Back at a known address: nothing new. Another address in the same IPv6 /64 is the same place.
    async with from_ip(app, "192.168.1.20") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 200
    for ip in ("2001:db8:1:2::10", "2001:db8:1:2:aaaa::1"):
        async with from_ip(app, ip) as machine:
            assert (await machine.get(PULL, headers=web.login)).status_code == 200
    [shown] = (await detail(c, env))["machine_list"]
    assert shown["new_ip"] == "2001:db8:1:2::10" and len(shown["known_ips"]) == 3

    entries = (await admin.get("/api/v1/audit", params={"action": "app_secrets.machine"})).json()["items"]
    new_ip = [e for e in entries if e["action"] == "app_secrets.machine.new_ip"]
    assert [e["details"]["first"] for e in reversed(new_ip)] == [True, False, False]
    assert {e["actor_type"] for e in new_ip} == {"system"}
    assert [e["action"] for e in entries].count("app_secrets.machine.ip_confirm") == 1
    # A changed secret is another read: a new line.
    assert (await add(c, env, [env.secret("C", "3", [web])])).status_code == 201
    async with from_ip(app, "192.168.1.20") as machine:
        assert (await machine.get(PULL, headers=web.login)).status_code == 200
    rows = (await c.get(f"{BASE}/environments/{env.id}/reads", params={"limit": 1})).json()
    assert len(rows) == 1 and len(rows[0]["versions"]) == 3 and rows[0]["count"] == 1


async def test_change_what_a_machine_may_read(make_client, admin, app):
    c, _account, _app, env = await setup(make_client, admin)
    assert (
        await add(c, env, [env.secret("A", "1"), env.secret("B", "2"), env.secret("C", "3")])
    ).status_code == 201
    web = await add_machine(c, env, "web-01", ["A"])
    shown = await detail(c, env)
    by_name = {n: next(s for s in shown["secret_list"] if s["id"] == sid) for n, sid in env.names.items()}

    def keys(*names: str) -> list[dict]:
        return [
            {
                "version_id": by_name[n]["current"]["id"],
                "key_wrapped": web.wrap(
                    by_name[n]["id"], by_name[n]["current"]["id"], env.keys[by_name[n]["current"]["id"]]
                ),
            }
            for n in names
        ]

    url = f"{BASE}/machines/{web.id}"
    # From A to B and C: the keys of B and C are needed, the key of A goes.
    body = {"all_secrets": False, "secret_ids": [env.names["B"], env.names["C"]]}
    r = await c.patch_json(url, {**body, "keys": keys("B")})
    assert r.status_code == 409 and r.json()["error"] == "app_secrets_changed"
    assert (await c.patch_json(url, {"all_secrets": True})).status_code == 422
    assert (await c.patch_json(url, {**body, "keys": keys("B", "C")})).status_code == 204
    async with from_ip(app, "192.168.1.20") as machine:
        assert web.open((await machine.get(PULL, headers=web.login)).json()) == {"B": "2", "C": "3"}
        # To everything: only the key of A is new.
        r = await c.patch_json(
            url, {"all_secrets": True, "secret_ids": [], "keys": keys("A"), "name": "web-1"}
        )
        assert r.status_code == 204
        answer = (await machine.get(PULL, headers=web.login)).json()
        assert web.open(answer) == {"A": "1", "B": "2", "C": "3"} and answer["machine"]["name"] == "web-1"
    async with get_sessionmaker()() as db:
        n = await db.scalars(
            select(AppSecretMachineKey).where(AppSecretMachineKey.machine_id == uuid.UUID(web.id))
        )
        assert len(list(n)) == 3


async def test_import_is_one_audit_line_with_a_count(make_client, admin):
    c, _account, _app, env = await setup(make_client, admin)
    batch = [env.secret(f"KEY_{i}", str(i)) for i in range(5)]
    assert (await add(c, env, batch, imported=True)).json() == {"created": 5}
    r = await admin.get("/api/v1/audit", params={"action": "app_secrets.secret"})
    [entry] = r.json()["items"]
    assert entry["action"] == "app_secrets.secret.import" and entry["details"]["count"] == 5


async def test_replacing_the_vault_key_takes_the_environment_keys_along(make_client, admin, app):
    c, account, _app, env = await setup(make_client, admin)
    assert (await add(c, env, [env.secret("A", "1")])).status_code == 201
    web = await add_machine(c, env, "web-01", None)
    old, new = account.user_key, os.urandom(64)
    rid = (await c.post_json(ROT, {"master_password_hash": account.password_hash})).json()["id"]
    staged = await stage_all(c, rid, old, new)
    assert staged["app_secret_env"] == 1
    private_key = reenc(old, new, await _private_key(await _user_id(c)))
    r = await c.post_json(f"{ROT}/{rid}/commit", commit_body(account, new, private_key))
    assert r.status_code == 200, r.text
    # The environment key is the same key, now under the new vault key; the machine notices nothing.
    [listed] = (await c.get(BASE)).json()["apps"][0]["environments"]
    from tests.bw_crypto import decrypt

    assert decrypt(listed["key_enc"], new[:32], new[32:]) == env.key
    async with from_ip(app, "192.168.1.20") as machine:
        assert web.open((await machine.get(PULL, headers=web.login)).json()) == {"A": "1"}
    # A tab that still has the old vault key cannot create an environment that nobody could open.
    stale = {"name": "staging", "key_enc": account.enc_bytes(os.urandom(32))}
    r = await c.post(
        f"{BASE}/apps/{listed['app_id']}/environments",
        json=stale,
        headers={**c.mutating_headers(), "X-VaultX-Key-Generation": "0"},
    )
    assert r.status_code == 409 and r.json()["error"] == "key_rotated"


def test_the_same_keys_and_formats_as_the_browser_and_the_cli():
    """frontend/src/appsecrets/crypto.test.ts opens the same file with the code of the browser and the CLI."""
    v = json.loads(VECTORS.read_text())
    env = Env(v["environment"]["id"], unb64u(v["environment"]["key"]))
    assert b64u(env.enc) == v["environment"]["enc_key"]
    assert env.name_hash(v["secret"]["name"]) == v["secret"]["name_hash"]
    sid, vid = v["secret"]["id"], v["secret"]["version_id"]
    assert unseal(env.enc, v["secret"]["name_enc"], f"name:{sid}").decode() == v["secret"]["name"]
    value_key = unseal(env.enc, v["secret"]["key_enc"], f"vk:{sid}:{vid}")
    doc = json.loads(unseal(value_key, v["secret"]["value_enc"], f"value:{sid}:{vid}"))
    assert doc == {"name": v["secret"]["name"], "value": v["secret"]["value"]}
    # Base64url has its own "_": the parts have a fixed length (22 and 43 characters).
    m = Machine(v["machine"]["id"], unb64u(v["machine"]["token"][27:]))
    assert m.token == v["machine"]["token"]
    assert m.login["Authorization"] == f"Bearer {v['machine']['login']}"
    assert unseal(env.enc, v["machine"]["wrap_key_enc"], f"machine:{m.id}") == m.wrap_key
    assert unseal(m.wrap_key, v["machine"]["key_wrapped"], f"mk:{m.id}:{sid}:{vid}") == value_key
