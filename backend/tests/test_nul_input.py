"""A NUL character (\\u0000) in a query parameter or JSON field is a bad request, not a server error.

PostgreSQL refuses NUL in text values; the ZAP API scan found 500s on /api/v1/users?q=%00,
/api/v1/admin/vaults?q=%00 and PUT /api/v1/inventory/clusterforge (via the audit log entry).
"""

from __future__ import annotations


async def test_nul_in_a_search_is_400(admin):
    for url in ("/api/v1/users?q=a%00b", "/api/v1/admin/vaults?q=%00"):
        r = await admin.get(url)
        assert r.status_code == 400, (url, r.text)
        assert r.json()["error"] == "bad_request"
        assert "NUL" in r.json()["detail"]


async def test_nul_in_a_json_field_is_400_and_nothing_is_saved(admin):
    r = await admin.post_json("/api/v1/links", {"url": "https://nul.example.com/", "name": "a\u0000b"})
    assert r.status_code == 400, r.text
    links = (await admin.get("/api/v1/links")).json()
    items = links["items"] if isinstance(links, dict) else links
    assert not [x for x in items if "nul.example.com" in x["url"]]
    # The session works on: the failed transaction was rolled back.
    assert (await admin.post_json("/api/v1/links", {"url": "https://ok.example.com/"})).status_code == 201
