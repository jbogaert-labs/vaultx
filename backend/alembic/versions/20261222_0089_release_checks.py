"""The last check for releases, shared by every node

``vaultx_release_checks``: the answer *About & updates* got from GitHub, so it is the same on every
node of a cluster instead of only on the node that asked.

Revision ID: 0089
Revises: 0088
Create Date: 2026-12-22 21:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0089"
down_revision: str | None = "0088"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "vaultx_release_checks",
        sa.Column("repo", sa.String(200), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("result", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.PrimaryKeyConstraint("repo", name=op.f("pk_vaultx_release_checks")),
    )


def downgrade() -> None:
    op.drop_table("vaultx_release_checks")
