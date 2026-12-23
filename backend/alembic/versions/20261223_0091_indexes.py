"""One index extra, fourteen fewer, and a unique fingerprint per crash report

``access_requests.user_id`` gets an index: deleting a user read the whole table. The fourteen indexes in
``REDUNDANT`` are the start of a longer index on the same table, which PostgreSQL uses just as well. The same
crash at the same moment on two nodes could give two rows. The fingerprint is now unique: the newest row keeps
it and counts on, an older one gets a fingerprint of its own. No row is removed.

Revision ID: 0091
Revises: 0090
Create Date: 2026-12-23 11:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0091"
down_revision: str | None = "0090"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

REDUNDANT: tuple[tuple[str, str], ...] = (
    ("teams", "organization_id"),
    ("npm_connections", "organization_id"),
    ("npm_hosts", "connection_id"),
    ("authentik_protections", "connection_id"),
    ("vault_devices", "user_id"),
    ("vault_notes", "user_id"),
    ("vault_note_versions", "note_id"),
    ("vault_config_versions", "file_id"),
    ("vault_collection_access", "collection_id"),
    ("vault_emergency_access", "grantor_id"),
    ("webauthn_credentials", "user_id"),
    ("link_tags", "user_id"),
    ("link_feeds", "user_id"),
    ("link_archives", "link_id"),
)


def upgrade() -> None:
    op.create_index("ix_access_requests_user_id", "access_requests", ["user_id"])
    for table, column in REDUNDANT:
        op.drop_index(f"ix_{table}_{column}", table_name=table)
    op.execute("LOCK TABLE crash_reports IN SHARE ROW EXCLUSIVE MODE")
    op.execute(
        "UPDATE crash_reports r SET fingerprint = left(r.fingerprint, 43) || '-' || r.id "
        "FROM crash_reports n WHERE n.fingerprint = r.fingerprint AND (n.last_seen, n.id) > (r.last_seen, r.id)"
    )
    op.drop_index("ix_crash_reports_fingerprint", table_name="crash_reports")
    op.create_index("ix_crash_reports_fingerprint", "crash_reports", ["fingerprint"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_crash_reports_fingerprint", table_name="crash_reports")
    op.create_index("ix_crash_reports_fingerprint", "crash_reports", ["fingerprint"])
    for table, column in reversed(REDUNDANT):
        op.create_index(f"ix_{table}_{column}", table, [column])
    op.drop_index("ix_access_requests_user_id", table_name="access_requests")
