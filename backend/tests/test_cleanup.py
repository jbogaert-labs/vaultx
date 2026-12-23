"""The hourly clean-up: old rows go, also of users who never come back; everything still in use stays."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.models import (
    LinkUploadPart,
    NtfyState,
    User,
    UserSession,
    VaultAccount,
    VaultAttachment,
    VaultCipher,
    VaultCipherVersion,
    VaultDevice,
    VaultFillEvent,
    VaultSend,
)
from app.services import cleanup
from tests.test_vault_org_ciphers import _item, _setup

NOW = datetime.now(UTC)


def _ago(**period: int) -> datetime:
    return NOW - timedelta(**period)


def _session(user_id, tag: str, **values) -> UserSession:
    fields = {"expires_at": NOW + timedelta(days=1), "last_seen_at": NOW} | values
    return UserSession(user_id=user_id, token_hash=tag, **fields)


def _device(user_id, tag: str, **values) -> VaultDevice:
    return VaultDevice(user_id=user_id, identifier=tag, name=tag, type=8, refresh_token_hash=tag, **values)


def _send(user_id, name: str, **values) -> VaultSend:
    fields = {
        "type": 0,
        "name": name,
        "key": "2.x",
        "revision_date": NOW,
        "deletion_date": NOW + timedelta(days=1),
    }
    return VaultSend(user_id=user_id, **fields | values)


def _version(cipher_id, user_id, days: int) -> VaultCipherVersion:
    at = _ago(days=days)
    return VaultCipherVersion(
        cipher_id=cipher_id, user_id=user_id, type=1, data={}, revision_date=at, replaced_at=at, reason="edit"
    )


async def _left(db, column) -> set:
    return set(await db.scalars(select(column)))


async def test_old_rows_go_and_the_rest_stays(admin, make_client, monkeypatch):
    monkeypatch.setattr(cleanup, "BATCH", 2)
    _, key, _, _, (bob, _, bob_bw) = await _setup(admin, make_client)
    r = await bob.post(
        "/api/ciphers/create", json={"cipher": _item(key, "x", None), "collectionIds": []}, headers=bob_bw
    )
    alive = uuid.UUID(r.json()["id"])
    gone_old, gone_recent = uuid.uuid4(), uuid.uuid4()
    upload = uuid.uuid4()

    async with get_sessionmaker()() as db:
        uid = await db.scalar(select(VaultAccount.user_id).where(VaultAccount.email == "bob@example.com"))
        user_id = await db.scalar(select(User.id).where(User.id == uid))
        existing = await _left(db, UserSession.token_hash)
        devices = await _left(db, VaultDevice.identifier)
        db.add_all(
            [_session(user_id, f"old{i}", expires_at=_ago(days=31)) for i in range(5)]
            + [
                _session(user_id, "revoked", revoked_at=_ago(days=31)),
                _session(user_id, "recent", expires_at=_ago(days=29)),
                _device(uid, "gone", revoked_at=_ago(days=181)),
                _device(uid, "signed-out", revoked_at=_ago(days=10)),
                _device(uid, "quiet", last_seen_at=_ago(days=900)),
                _send(uid, "past", deletion_date=_ago(minutes=1)),
                _send(uid, "open"),
                NtfyState(key="old", updated_at=_ago(days=91)),
                NtfyState(key="open", open=True, updated_at=_ago(days=91)),
                NtfyState(key="new", updated_at=_ago(days=1)),
                VaultFillEvent(
                    user_id=uid, cipher_id=alive, host="old", kind="fill", occurred_at=_ago(days=31)
                ),
                VaultFillEvent(user_id=uid, cipher_id=alive, host="new", kind="fill", occurred_at=NOW),
                VaultAttachment(
                    cipher_id=alive, user_id=uid, file_name="stopped", size=1, created_at=_ago(hours=2)
                ),
                VaultAttachment(cipher_id=alive, user_id=uid, file_name="busy", size=1, created_at=NOW),
                VaultAttachment(
                    cipher_id=alive,
                    user_id=uid,
                    file_name="done",
                    size=1,
                    data=b"x",
                    created_at=_ago(days=900),
                    uploaded_at=_ago(days=900),
                ),
                LinkUploadPart(
                    user_id=user_id, upload_id=upload, idx=0, size=1, data=b"x", created_at=_ago(hours=13)
                ),
                LinkUploadPart(user_id=user_id, upload_id=upload, idx=1, size=1, data=b"x", created_at=NOW),
                _version(alive, uid, 900),
                _version(gone_old, uid, 900),
                _version(gone_old, uid, 181),
                _version(gone_recent, uid, 900),
                _version(gone_recent, uid, 179),
            ]
        )
        await db.commit()

        done = await cleanup.clean_up(db, get_settings(), NOW)
        assert done == {
            "vault_sends": 1,
            "user_sessions": 6,
            "vault_devices": 1,
            "ntfy_states": 1,
            "vault_fill_events": 1,
            "vault_attachments": 1,
            "link_upload_parts": 1,
            "vault_cipher_versions": 2,
        }
        assert await _left(db, UserSession.token_hash) == existing | {"recent"}
        assert await _left(db, VaultDevice.identifier) == devices | {"signed-out", "quiet"}
        assert await _left(db, VaultSend.name) == {"open"}
        assert await _left(db, NtfyState.key) >= {"open", "new"}
        assert await _left(db, VaultFillEvent.host) == {"new"}
        assert await _left(db, VaultAttachment.file_name) == {"busy", "done"}
        assert await _left(db, LinkUploadPart.idx) == {1}
        # The history of an item that was deleted recently stays complete, also its older versions.
        kept = list(await db.scalars(select(VaultCipherVersion.cipher_id)))
        assert sorted(map(str, kept)) == sorted(map(str, [alive, gone_recent, gone_recent]))
        assert await _left(db, VaultCipher.id) == {alive}
        assert await cleanup.clean_up(db, get_settings(), NOW) == {}


async def test_versions_of_deleted_items_can_stay_for_ever(admin, make_client):
    await _setup(admin, make_client)
    async with get_sessionmaker()() as db:
        uid = await db.scalar(select(VaultAccount.user_id).limit(1))
        db.add(_version(uuid.uuid4(), uid, 900))
        await db.commit()
        settings = get_settings().model_copy(update={"vault_deleted_versions_days": 0})
        assert await cleanup.clean_up(db, settings, NOW) == {}
        assert await cleanup.clean_up(db, get_settings(), NOW) == {"vault_cipher_versions": 1}
