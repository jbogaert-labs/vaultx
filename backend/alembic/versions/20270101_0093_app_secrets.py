"""App secrets: secrets per app and environment for servers, containers and scripts

The tables of the plugin app-geheimen (off by default): apps, environments, secrets with their current and
previous value, machines with their grants and keys, and who read what when. Everything a secret says is
stored encrypted by the browser of the owner; nothing is filled in by this migration.

Revision ID: 0093
Revises: 0092
Create Date: 2027-01-01 22:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0093"
down_revision: str | None = "0092"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "app_secret_apps",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["vault_accounts.user_id"],
            name=op.f("fk_app_secret_apps_user_id_vault_accounts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secret_apps")),
        sa.UniqueConstraint("user_id", "name", name="uq_app_secret_apps_user_name"),
    )
    op.create_table(
        "app_secret_envs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("app_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("key_enc", sa.Text(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["app_id"],
            ["app_secret_apps.id"],
            name=op.f("fk_app_secret_envs_app_id_app_secret_apps"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["vault_accounts.user_id"],
            name=op.f("fk_app_secret_envs_user_id_vault_accounts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secret_envs")),
        sa.UniqueConstraint("app_id", "name", name="uq_app_secret_envs_app_name"),
    )
    op.create_index(op.f("ix_app_secret_envs_user_id"), "app_secret_envs", ["user_id"])
    op.create_table(
        "app_secret_machines",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("env_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("auth_hash", sa.String(length=64), nullable=False),
        sa.Column("wrap_key_enc", sa.Text(), nullable=False),
        sa.Column("all_secrets", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("allowed_networks", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_ip", sa.String(length=64), nullable=True),
        sa.Column("last_versions", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("known_ips", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("new_ip", sa.String(length=64), nullable=True),
        sa.Column("new_ip_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["env_id"],
            ["app_secret_envs.id"],
            name=op.f("fk_app_secret_machines_env_id_app_secret_envs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secret_machines")),
        sa.UniqueConstraint("auth_hash", name=op.f("uq_app_secret_machines_auth_hash")),
    )
    op.create_index(op.f("ix_app_secret_machines_env_id"), "app_secret_machines", ["env_id"])
    op.create_table(
        "app_secrets",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("env_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name_enc", sa.Text(), nullable=False),
        sa.Column("name_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["env_id"],
            ["app_secret_envs.id"],
            name=op.f("fk_app_secrets_env_id_app_secret_envs"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secrets")),
        sa.UniqueConstraint("env_id", "name_hash", name="uq_app_secrets_env_name_hash"),
    )
    op.create_table(
        "app_secret_grants",
        sa.Column("machine_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("secret_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["machine_id"],
            ["app_secret_machines.id"],
            name=op.f("fk_app_secret_grants_machine_id_app_secret_machines"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["secret_id"],
            ["app_secrets.id"],
            name=op.f("fk_app_secret_grants_secret_id_app_secrets"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("machine_id", "secret_id", name=op.f("pk_app_secret_grants")),
    )
    op.create_index(op.f("ix_app_secret_grants_secret_id"), "app_secret_grants", ["secret_id"])
    op.create_table(
        "app_secret_reads",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("machine_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("env_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("first_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("ip", sa.String(length=64), nullable=True),
        sa.Column("client", sa.String(length=64), nullable=True),
        sa.Column("outcome", sa.String(length=16), nullable=False),
        sa.Column("versions", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("digest", sa.String(length=64), nullable=False),
        sa.ForeignKeyConstraint(
            ["env_id"],
            ["app_secret_envs.id"],
            name=op.f("fk_app_secret_reads_env_id_app_secret_envs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["machine_id"],
            ["app_secret_machines.id"],
            name=op.f("fk_app_secret_reads_machine_id_app_secret_machines"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secret_reads")),
    )
    op.create_index(op.f("ix_app_secret_reads_env_id"), "app_secret_reads", ["env_id"])
    op.create_index("ix_app_secret_reads_machine_last", "app_secret_reads", ["machine_id", "last_at"])
    op.create_table(
        "app_secret_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("secret_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(length=8), nullable=False),
        sa.Column("key_enc", sa.Text(), nullable=False),
        sa.Column("value_enc", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["secret_id"],
            ["app_secrets.id"],
            name=op.f("fk_app_secret_versions_secret_id_app_secrets"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_app_secret_versions")),
        sa.UniqueConstraint("secret_id", "state", name="uq_app_secret_versions_secret_state"),
        sa.UniqueConstraint("secret_id", "version", name="uq_app_secret_versions_secret_version"),
    )
    op.create_table(
        "app_secret_machine_keys",
        sa.Column("machine_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key_wrapped", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["machine_id"],
            ["app_secret_machines.id"],
            name=op.f("fk_app_secret_machine_keys_machine_id_app_secret_machines"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["version_id"],
            ["app_secret_versions.id"],
            name=op.f("fk_app_secret_machine_keys_version_id_app_secret_versions"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("machine_id", "version_id", name=op.f("pk_app_secret_machine_keys")),
    )
    op.create_index(op.f("ix_app_secret_machine_keys_version_id"), "app_secret_machine_keys", ["version_id"])


def downgrade() -> None:
    op.drop_table("app_secret_machine_keys")
    op.drop_table("app_secret_versions")
    op.drop_table("app_secret_reads")
    op.drop_table("app_secret_grants")
    op.drop_table("app_secrets")
    op.drop_table("app_secret_machines")
    op.drop_table("app_secret_envs")
    op.drop_table("app_secret_apps")
