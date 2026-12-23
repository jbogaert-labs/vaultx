"""Large selections in the vault: few queries, a valid audit chain, and nobody waiting for each other."""

from __future__ import annotations

import asyncio
from uuid import UUID

from sqlalchemy import event, func, select

from app.core.db import get_engine, get_sessionmaker
from app.models import AuditLog, VaultCipher, VaultCipherVersion
from app.services.audit import AuditService
from app.services.principal import Actor
from app.services.vault_trash import VaultTrash
from tests.test_vault_org_ciphers import _item, _setup
from tests.test_vault_trash import _age


async def _create(client, bw, key, org_id: str | None, collection: str | None, n: int) -> list[str]:
    ids = []
    for i in range(n):
        body = {
            "cipher": _item(key, f"item {i}", org_id),
            "collectionIds": [collection] if collection else [],
        }
        r = await client.post("/api/ciphers/create", json=body, headers=bw)
        assert r.status_code == 200, r.text
        ids.append(r.json()["id"])
    return ids


async def _copy(ids: list[str], n: int) -> list[str]:
    """More of the same items, straight in the database."""
    async with get_sessionmaker()() as db:
        src = await db.get(VaultCipher, ids[0])
        extra = [
            VaultCipher(
                user_id=src.user_id,
                organization_id=src.organization_id,
                type=src.type,
                data=src.data,
                revision_date=src.revision_date,
            )
            for _unused in range(n)
        ]
        db.add_all(extra)
        await db.commit()
        return [str(x.id) for x in extra]


async def _count(coro) -> tuple[object, int]:
    seen = 0

    def on(*_args) -> None:
        nonlocal seen
        seen += 1

    engine = get_engine().sync_engine
    event.listen(engine, "before_cursor_execute", on)
    try:
        return await coro, seen
    finally:
        event.remove(engine, "before_cursor_execute", on)


async def test_large_selection_uses_few_queries_and_keeps_the_audit_chain(admin, make_client):
    org, key, cols, (olga, olga_bw), _ = await _setup(admin, make_client)
    own = await _create(olga, olga_bw, key, None, None, 1)
    own += await _copy(own, 59)
    shared = await _create(olga, olga_bw, key, org["id"], cols["Servers"], 1)
    shared += await _copy(shared, 59)
    ids = own + shared

    r, queries = await _count(olga.put("/api/ciphers/delete", json={"ids": ids}, headers=olga_bw))
    assert r.status_code == 200, r.text
    assert queries < 60, queries
    r = await olga.put("/api/ciphers/restore", json={"ids": ids}, headers=olga_bw)
    assert r.status_code == 200, r.text
    assert {x["id"] for x in r.json()["data"]} == set(ids)
    r, queries = await _count(olga.post("/api/ciphers/delete", json={"ids": ids}, headers=olga_bw))
    assert r.status_code == 200, r.text
    assert queries < 60, queries

    async with get_sessionmaker()() as db:
        assert await db.scalar(select(func.count()).select_from(VaultCipher)) == 0
        kept = (await db.scalars(select(VaultCipherVersion))).all()
        assert {str(v.cipher_id) for v in kept} == set(ids)
        assert all(v.data and v.reason == "delete" for v in kept)
        for action in ("trash", "restore", "delete"):
            rows = await db.scalars(select(AuditLog).where(AuditLog.action == f"vault.item.{action}"))
            per_item = {row.target_id: row.organization_id for row in rows}
            assert set(per_item) == set(ids)
            assert {per_item[i] for i in shared} == {UUID(org["id"])}
            assert {per_item[i] for i in own} == {None}
        for chain in (None, UUID(org["id"])):
            assert (await AuditService(db).verify(chain)).valid


async def test_only_the_newest_versions_stay_after_a_bulk_delete(admin, make_client):
    from app.repositories import VaultCipherVersionRepository

    _, key, _, (olga, olga_bw), _ = await _setup(admin, make_client)
    [cid] = await _create(olga, olga_bw, key, None, None, 1)
    async with get_sessionmaker()() as db:
        repo = VaultCipherVersionRepository(db)
        made = [
            (await repo.keep_many([UUID(cid)], reason="edit", replaced_by="x" * 400, keep=3))[UUID(cid)]
            for _unused in range(5)
        ]
        await db.commit()
        left = await db.scalars(select(VaultCipherVersion.id).order_by(VaultCipherVersion.id))
        assert list(left) == made[-3:]


async def test_selections_in_another_order_do_not_block_each_other(admin, make_client):
    """Mixed selections of two people, own and shared items in any order: all succeed."""
    org, key, cols, (olga, olga_bw), (bob, _, bob_bw) = await _setup(admin, make_client)
    olga_own = await _create(olga, olga_bw, key, None, None, 2)
    bob_own = await _create(bob, bob_bw, key, None, None, 2)
    shared = await _create(olga, olga_bw, key, org["id"], cols["Servers"], 6)

    for _round in range(4):
        for path in ("delete", "restore"):
            answers = await asyncio.wait_for(
                asyncio.gather(
                    olga.put(f"/api/ciphers/{path}", json={"ids": olga_own + shared}, headers=olga_bw),
                    bob.put(f"/api/ciphers/{path}", json={"ids": shared[::-1] + bob_own}, headers=bob_bw),
                    olga.put(f"/api/ciphers/{path}", json={"ids": shared[:1]}, headers=olga_bw),
                    bob.put(f"/api/ciphers/{path}", json={"ids": bob_own}, headers=bob_bw),
                ),
                30,
            )
            assert [r.status_code for r in answers] == [200] * 4, [r.text for r in answers]


async def test_a_refused_shared_item_leaves_the_own_items_alone(admin, make_client):
    org, key, cols, (olga, olga_bw), (bob, _, bob_bw) = await _setup(admin, make_client)
    own = await _create(bob, bob_bw, key, None, None, 1)
    readonly = await _create(olga, olga_bw, key, org["id"], cols["Docs"], 1)
    r = await bob.put("/api/ciphers/delete", json={"ids": own + readonly}, headers=bob_bw)
    assert r.status_code == 403, r.text
    async with get_sessionmaker()() as db:
        assert (await db.get(VaultCipher, UUID(own[0]))).deleted_at is None


async def test_emptying_the_trash_goes_in_groups(admin, make_client, monkeypatch):
    monkeypatch.setattr("app.services.vault_trash.BATCH", 2)
    _, key, _, (olga, olga_bw), _ = await _setup(admin, make_client)
    ids = await _create(olga, olga_bw, key, None, None, 1)
    ids += await _copy(ids, 4)
    await _age(ids, 40)
    async with get_sessionmaker()() as db:
        result = await VaultTrash(db).purge(30, Actor.system("test"))
        assert (result.total, len(result.owners)) == (5, 1)
        assert await db.scalar(select(func.count()).select_from(VaultCipher)) == 0
        assert (await AuditService(db).verify(None)).valid
