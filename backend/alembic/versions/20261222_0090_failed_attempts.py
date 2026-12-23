"""Counters shared by every node

``failed_attempts``: one row per failed attempt, removed after a week.

Revision ID: 0090
Revises: 0089
Create Date: 2026-12-22 21:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0090"
down_revision: str | None = "0089"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "failed_attempts",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("scope", sa.String(20), nullable=False),
        sa.Column("key", sa.String(64), nullable=False),
        sa.Column(
            "at", sa.DateTime(timezone=True), server_default=sa.text("clock_timestamp()"), nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_failed_attempts")),
    )
    op.create_index("ix_failed_attempts_scope_key_at", "failed_attempts", ["scope", "key", "at"])
    op.create_index(op.f("ix_failed_attempts_at"), "failed_attempts", ["at"])


def downgrade() -> None:
    op.drop_table("failed_attempts")
