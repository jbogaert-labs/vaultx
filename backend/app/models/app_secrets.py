"""App secrets (plugin app-geheimen): secrets per app and environment for servers, containers and scripts.

End-to-end encrypted: the browser of the owner encrypts, the machine decrypts with the key in its token.
The server stores ciphertexts and cannot read a name or a value of a secret. See docs/app-geheimen.md for the
keys and the threat model.

Readable for the server, on purpose: the names of apps, environments and machines (the audit log and the
notifications show them), who may read which secret, and who read what when from where.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, new_uuid, utcnow


class AppSecretApp(Base):
    """An app (for example "nextcloud") of one user; it holds environments."""

    __tablename__ = "app_secret_apps"
    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_app_secret_apps_user_name"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("vault_accounts.user_id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSecretEnvironment(Base):
    """An environment of an app (for example "production"), with its own key."""

    __tablename__ = "app_secret_envs"
    __table_args__ = (UniqueConstraint("app_id", "name", name="uq_app_secret_envs_app_name"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    app_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_apps.id", ondelete="CASCADE")
    )
    # Also here, next to the app: replacing the vault key looks up the rows of one vault.
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("vault_accounts.user_id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    # The environment key (256 bits), encrypted with the owner's vault key (EncString type 2).
    key_enc: Mapped[str] = mapped_column(Text)
    # Goes up with every change to the secrets or the machines of this environment.
    revision: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSecret(Base):
    """One secret of an environment. The name is encrypted; ``name_hash`` (HMAC with a key from the
    environment key) only lets the server refuse the same name twice."""

    __tablename__ = "app_secrets"
    __table_args__ = (UniqueConstraint("env_id", "name_hash", name="uq_app_secrets_env_name_hash"),)

    # Chosen by the browser and authenticated along with every ciphertext of this secret.
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    env_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_envs.id", ondelete="CASCADE")
    )
    name_enc: Mapped[str] = mapped_column(Text)
    name_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSecretVersion(Base):
    """A value of a secret. Only the current one and, while it is being replaced, the previous one exist."""

    __tablename__ = "app_secret_versions"
    __table_args__ = (
        UniqueConstraint("secret_id", "version", name="uq_app_secret_versions_secret_version"),
        UniqueConstraint("secret_id", "state", name="uq_app_secret_versions_secret_state"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    secret_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secrets.id", ondelete="CASCADE")
    )
    version: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(8))  # current | previous
    # The value key of this version, encrypted with the environment key.
    key_enc: Mapped[str] = mapped_column(Text)
    # Name and value together, encrypted with the value key.
    value_enc: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSecretMachine(Base):
    """A machine (server, container, script) with its own read-only token for one environment.

    The token itself is nowhere on the server: ``auth_hash`` is the SHA-256 of the login key the machine
    derives from it, ``wrap_key_enc`` the key the machine unwraps value keys with, encrypted with the
    environment key so the owner's browser can grant a new secret later.
    """

    __tablename__ = "app_secret_machines"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    env_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_envs.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    auth_hash: Mapped[str] = mapped_column(String(64), unique=True)
    wrap_key_enc: Mapped[str] = mapped_column(Text)
    # True: every secret of the environment, also the ones added later. False: only the grants.
    all_secrets: Mapped[bool] = mapped_column(Boolean, default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Networks (CIDR) the machine may read from; empty = from anywhere.
    allowed_networks: Mapped[list] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_ip: Mapped[str | None] = mapped_column(String(64))
    # What the machine got at its last read: {secret id: version number}.
    last_versions: Mapped[dict] = mapped_column(JSONB, default=dict)
    # The addresses it read from: [{"ip", "first", "last"}], the newest last.
    known_ips: Mapped[list] = mapped_column(JSONB, default=list)
    # A read from an address it never used before, until the owner confirms it.
    new_ip: Mapped[str | None] = mapped_column(String(64))
    new_ip_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AppSecretGrant(Base):
    """A machine may read this secret (machines with ``all_secrets`` have no grants)."""

    __tablename__ = "app_secret_grants"

    machine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_machines.id", ondelete="CASCADE"), primary_key=True
    )
    secret_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secrets.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class AppSecretMachineKey(Base):
    """The value key of one version, encrypted for one machine. Without this row a machine cannot open
    the version, whatever the server sends it."""

    __tablename__ = "app_secret_machine_keys"

    machine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_machines.id", ondelete="CASCADE"), primary_key=True
    )
    version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("app_secret_versions.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    key_wrapped: Mapped[str] = mapped_column(Text)


class AppSecretRead(Base):
    """Who read what and when. Identical reads of a machine from the same address on the same day are one
    row with a counter, because a machine may ask every minute."""

    __tablename__ = "app_secret_reads"
    __table_args__ = (Index("ix_app_secret_reads_machine_last", "machine_id", "last_at"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    machine_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_machines.id", ondelete="CASCADE")
    )
    env_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_secret_envs.id", ondelete="CASCADE"), index=True
    )
    first_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    count: Mapped[int] = mapped_column(Integer, default=1)
    ip: Mapped[str | None] = mapped_column(String(64))
    client: Mapped[str | None] = mapped_column(String(64))
    outcome: Mapped[str] = mapped_column(String(16))  # ok | revoked | expired | ip
    # {secret id: version number} as delivered; empty for a refused read.
    versions: Mapped[dict] = mapped_column(JSONB, default=dict)
    # SHA-256 over address, outcome and versions: the same digest on the same day = the same row.
    digest: Mapped[str] = mapped_column(String(64))


__all__ = [
    "AppSecret",
    "AppSecretApp",
    "AppSecretEnvironment",
    "AppSecretGrant",
    "AppSecretMachine",
    "AppSecretMachineKey",
    "AppSecretRead",
    "AppSecretVersion",
]
