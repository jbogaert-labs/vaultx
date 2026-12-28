"""VaultX Invuller meldt wat ze invulde (id en host); Mijn kluis en /api/v1/stats tonen het."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from tests.test_vault import bearer, enroll, login_item

CSRF = {"X-VaultX-CSRF": "1"}


async def _item(c, account, bw, name: str) -> str:
    r = await c.post("/api/ciphers", json=login_item(account, name, "jordan", "geheim"), headers=bw)
    assert r.status_code == 200, r.text
    return r.json()["id"]


async def test_fill_events_insights_and_stats(make_client):
    c = await make_client()
    account = await enroll(c, "jordan")
    bw = await bearer(c, account)
    grafana = await _item(c, account, bw, "Grafana")
    proxmox = await _item(c, account, bw, "Proxmox")

    # Iemand anders: zijn items tellen niet mee bij jordan, en jordan kan er niets voor melden.
    other_c = await make_client()
    other = await enroll(other_c, "ander")
    other_bw = await bearer(other_c, other)
    foreign = await _item(other_c, other, other_bw, "Ander")

    old = (datetime.now(UTC) - timedelta(days=40)).isoformat()
    events = [
        {"item_id": grafana, "host": "grafana.example.com", "kind": "fill"},
        {"item_id": grafana, "host": "grafana.example.com", "kind": "fill"},
        {"item_id": proxmox, "host": "pve.lan:8006", "kind": "fill"},
        {"item_id": proxmox, "host": "pve.lan:8006", "kind": "failed"},
        {"item_id": grafana, "host": "grafana.example.com", "kind": "passkey"},
        {"item_id": foreign, "host": "x.example.com", "kind": "fill"},  # niet van jordan
        {"item_id": str(uuid.uuid4()), "host": "x.example.com", "kind": "fill"},  # bestaat niet
        {"item_id": grafana, "host": "grafana.example.com", "kind": "fill", "at": old},  # te oud
    ]
    r = await c.post("/api/vaultx/fill-events", json={"events": events}, headers=bw)
    assert r.status_code == 200, r.text
    assert r.json() == {"saved": 5}

    # Enkel met een kluis-token (de extensie), niet zonder.
    anon = await make_client()
    r = await anon.post("/api/vaultx/fill-events", json={"events": events[:1]})
    assert r.status_code == 401

    # Geen URL, pad of inhoud: enkel een host.
    for bad in ("https://grafana.example.com/login", "grafana.example.com/login?x=1", "a b", ""):
        r = await c.post(
            "/api/vaultx/fill-events",
            json={"events": [{"item_id": grafana, "host": bad, "kind": "fill"}]},
            headers=bw,
        )
        assert r.status_code == 400, bad
    r = await c.post(
        "/api/vaultx/fill-events",
        json={"events": [{"item_id": grafana, "host": "a.b", "kind": "password"}]},
        headers=bw,
    )
    assert r.status_code == 400

    r = await c.get("/api/v1/vault/fill-insights")
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store, no-transform"
    d = r.json()
    assert d["days"] == 30 and d["fills"] == 3 and d["failures"] == 1 and d["passkeys"] == 1
    # Mislukte logins eerst; een aanmelding met een passkey telt apart.
    assert [(i["item_id"], i["host"], i["fills"], i["failures"], i["passkeys"]) for i in d["items"]] == [
        (proxmox, "pve.lan:8006", 1, 1, 0),
        (grafana, "grafana.example.com", 2, 0, 1),
    ]
    assert d["items"][0]["last_failure_at"] and d["items"][1]["last_failure_at"] is None
    assert d["items"][1]["last_passkey_at"] and d["items"][0]["last_passkey_at"] is None

    # De ander ziet niets van jordan.
    r = await other_c.get("/api/v1/vault/fill-insights")
    assert r.json()["items"] == []

    r = await c.get("/api/v1/stats")
    assert r.status_code == 200, r.text
    assert r.json()["invuller"] == {
        "devices_with_authentik_unlock": 0,
        "users_with_authentik_unlock": 0,
        "fills_last_24h": 3,
        "failed_logins_last_24h": 1,
    }


async def test_forget_what_one_browser_reported_or_everything(make_client):
    """Inzicht uit in de extensie wist enkel wat die browser meldde; Mijn kluis wist alles van jou."""
    c = await make_client()
    account = await enroll(c, "jordan")
    laptop = await bearer(c, account, "laptop")
    phone = await bearer(c, account, "telefoon")
    grafana = await _item(c, account, laptop, "Grafana")

    other_c = await make_client()
    other = await enroll(other_c, "ander")
    other_bw = await bearer(other_c, other)
    foreign = await _item(other_c, other, other_bw, "Ander")
    r = await other_c.post(
        "/api/vaultx/fill-events",
        json={"events": [{"item_id": foreign, "host": "x.example.com", "kind": "fill"}]},
        headers=other_bw,
    )
    assert r.json() == {"saved": 1}

    async def report(headers, host: str, times: int) -> None:
        events = [{"item_id": grafana, "host": host, "kind": "fill"}] * times
        r = await c.post("/api/vaultx/fill-events", json={"events": events}, headers=headers)
        assert r.status_code == 200 and r.json() == {"saved": times}, r.text

    async def fills() -> dict[str, int]:
        r = await c.get("/api/v1/vault/fill-insights")
        assert r.status_code == 200, r.text
        return {i["host"]: i["fills"] for i in r.json()["items"]}

    await report(laptop, "laptop.example.com", 2)
    await report(phone, "telefoon.example.com", 3)
    assert await fills() == {"laptop.example.com": 2, "telefoon.example.com": 3}

    # De extensie op de laptop zet inzicht uit: enkel wat de laptop meldde gaat weg.
    anon = await make_client()
    assert (await anon.delete("/api/vaultx/fill-events")).status_code == 401
    r = await c.delete("/api/vaultx/fill-events", headers=laptop)
    assert r.status_code == 200 and r.json() == {"deleted": 2}, r.text
    assert await fills() == {"telefoon.example.com": 3}
    # Nog eens: niets meer te wissen, geen fout.
    r = await c.delete("/api/vaultx/fill-events", headers=laptop)
    assert r.status_code == 200 and r.json() == {"deleted": 0}

    # Mijn kluis > Inzicht wissen: alles van jordan, niets van de ander.
    await report(laptop, "laptop.example.com", 1)
    assert (await anon.delete("/api/v1/vault/fill-insights", headers=CSRF)).status_code == 401
    assert (await c.delete("/api/v1/vault/fill-insights")).status_code == 403  # zonder CSRF-header
    r = await c.delete("/api/v1/vault/fill-insights", headers=CSRF)
    assert r.status_code == 200 and r.json() == {"deleted": 4}, r.text
    assert await fills() == {}
    r = await other_c.get("/api/v1/vault/fill-insights")
    assert [(i["host"], i["fills"]) for i in r.json()["items"]] == [("x.example.com", 1)]

    # Wie daarna weer meldt (inzicht staat nog aan in die browser), verschijnt gewoon opnieuw.
    await report(phone, "telefoon.example.com", 1)
    assert await fills() == {"telefoon.example.com": 1}
