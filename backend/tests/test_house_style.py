"""Huisstijl: accentkleur, achtergrond en logo; wie wijzigt ze, en welke bestanden mogen niet."""

from __future__ import annotations

import pytest

URL = "/api/v1/house-style"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
JPEG = b"\xff\xd8\xff\xe0" + b"\x01" * 200
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x02" * 200


async def _upload(c, kind: str, data: bytes, *, step: int = 900_000, total: int | None = None):
    r = None
    for start in range(0, len(data), step):
        r = await c.put(
            f"{URL}/{kind}",
            params={"offset": start, "total": total or len(data)},
            content=data[start : start + step],
            headers={**c.mutating_headers(), "Content-Type": "application/octet-stream"},
        )
        if r.status_code != 200:
            break
    return r


async def _put(c, body: dict):
    return await c.request("PUT", URL, json=body, headers=c.mutating_headers())


async def test_nothing_set_means_the_standard_look(make_client):
    anon = await make_client()
    r = await anon.get(URL)
    assert r.status_code == 200, r.text
    assert r.json() == {"accent": None, "background_on": True, "background": None, "logo": None}
    assert (await anon.get(f"{URL}/logo")).status_code == 404


async def test_accent_and_images_for_everyone(admin, make_client):
    r = await _put(admin, {"accent": "#FF8800"})
    assert r.status_code == 200 and r.json()["accent"] == "#ff8800", r.text
    big = JPEG + b"\x03" * 2_500_000  # drie stukken
    r = await _upload(admin, "background", big)
    assert r.status_code == 200, r.text
    r = await _upload(admin, "logo", WEBP)
    assert r.status_code == 200, r.text

    anon = await make_client()  # de loginpagina toont ze ook
    style = (await anon.get(URL)).json()
    img = await anon.get(style["background"])
    assert img.content == big and img.headers["content-type"] == "image/jpeg"
    assert img.headers["x-content-type-options"] == "nosniff"
    assert (await anon.get(style["logo"])).headers["content-type"] == "image/webp"

    # Uitzetten houdt de foto bij; de kleur blijft staan.
    r = await _put(admin, {"background_on": False})
    assert r.json() == {**style, "background_on": False}
    # Een nieuwe afbeelding krijgt een nieuw adres.
    await _upload(admin, "logo", PNG)
    assert (await anon.get(URL)).json()["logo"] != style["logo"]

    # Elk onderdeel apart terug naar de standaard.
    assert (await admin.delete_(f"{URL}/logo")).json()["logo"] is None
    assert (await admin.delete_(f"{URL}/background")).json()["background"] is None
    assert (await _put(admin, {"accent": None})).json()["accent"] is None

    items = (await admin.get("/api/v1/audit")).json()["items"]
    assert {"house_style.update", "house_style.upload", "house_style.remove"} <= {a["action"] for a in items}


@pytest.mark.parametrize(
    "data",
    [
        b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        b'<?xml version="1.0"?><svg/>',
        b"<!doctype html><script>1</script>",
        b"GIF89a" + b"\x00" * 50,
        b"RIFF\x00\x00\x00\x00WAVE" + b"\x00" * 50,
        b"\x89PN",
    ],
)
async def test_other_files_are_refused(admin, data):
    r = await _upload(admin, "logo", data)
    assert r.status_code == 422 and "PNG" in r.json()["detail"], r.text
    assert (await admin.get(URL)).json()["logo"] is None


async def test_size_limits_and_broken_uploads(admin):
    r = await _upload(admin, "logo", PNG + b"\x00" * 1024 * 1024)
    assert r.status_code == 422 and "1 MB" in r.json()["detail"], r.text
    r = await _upload(admin, "background", PNG, total=5 * 1024 * 1024 + 1)
    assert r.status_code == 422 and "5 MB" in r.json()["detail"], r.text
    r = await _upload(admin, "background", PNG + b"\x00" * 1_200_000, step=1_100_000)
    assert r.status_code == 422, r.text

    # Een stuk dat niet aansluit: geweigerd, en de vorige afbeelding blijft.
    await _upload(admin, "logo", PNG)
    before = (await admin.get(URL)).json()["logo"]
    r = await admin.put(
        f"{URL}/logo", params={"offset": 10, "total": 20}, content=b"x" * 10, headers=admin.mutating_headers()
    )
    assert r.status_code == 409, r.text
    r = await _upload(admin, "logo", JPEG, total=1000)  # nog niet volledig
    assert r.status_code == 200 and r.json()["logo"] == before
    assert (await admin.get(before)).content == PNG


async def test_only_an_administrator_changes_it(make_client):
    c = await make_client()
    await c.login("jordan")
    assert (await _put(c, {"accent": "#112233"})).status_code == 403
    assert (await _upload(c, "logo", PNG)).status_code == 403
    assert (await c.delete_(f"{URL}/logo")).status_code == 403
    anon = await make_client()
    assert (await anon.put(f"{URL}/logo", params={"total": 5}, content=b"12345")).status_code in (401, 403)


@pytest.mark.parametrize("value", ["red", "#fff", "#12345g", "#112233;}body{display:none", ""])
async def test_accent_must_be_a_hex_colour(admin, value):
    assert (await _put(admin, {"accent": value})).status_code == 422


async def test_everyone_picks_dark_or_light(make_client):
    c = await make_client()
    await c.login("jordan")
    assert (await c.get("/api/v1/me")).json()["theme"] is None
    for value in ("dark", "light", None):
        r = await c.request("PUT", "/api/v1/me/theme", json={"theme": value}, headers=c.mutating_headers())
        assert r.status_code == 200, r.text
        assert (await c.get("/api/v1/me")).json()["theme"] == value
    r = await c.request("PUT", "/api/v1/me/theme", json={"theme": "x"}, headers=c.mutating_headers())
    assert r.status_code == 422
