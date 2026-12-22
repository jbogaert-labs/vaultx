"""House style (accent colour, background, logo) and dark or light per person

``house_style`` (one row) and ``house_style_images`` hold the look of the installation; both start
empty, so nothing changes until an administrator picks something. ``users.theme`` is ``dark``,
``light`` or empty (follow the system, as before).

Revision ID: 0088
Revises: 0087
Create Date: 2026-12-22 20:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0088"
down_revision: str | None = "0087"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "house_style",
        sa.Column("id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("accent", sa.String(7), nullable=True),
        sa.Column("background_on", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.CheckConstraint("id = 1", name=op.f("ck_house_style_single_row")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_house_style")),
    )
    op.create_table(
        "house_style_images",
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("media_type", sa.String(32), nullable=True),
        sa.Column("sha256", sa.String(64), nullable=True),
        sa.Column("data", sa.LargeBinary(), nullable=True),
        sa.Column("pending", sa.LargeBinary(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.PrimaryKeyConstraint("kind", name=op.f("pk_house_style_images")),
    )
    op.add_column("users", sa.Column("theme", sa.String(8), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "theme")
    op.drop_table("house_style_images")
    op.drop_table("house_style")
