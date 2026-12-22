"""Who set a link's address

``links.url_set_by``: the member of a shared collection who added the link or last changed its
address (empty = the owner). Fetching the link (check, readable copy, preview) uses the network
rights of the owner and of that member together, whichever is the smallest.

Revision ID: 0087
Revises: 0086
Create Date: 2026-12-22 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0087"
down_revision: str | None = "0086"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("links", sa.Column("url_set_by", postgresql.UUID(as_uuid=True), nullable=True))
    # Links that members added before: the member who queued the readable copy.
    op.execute(
        "UPDATE links SET url_set_by = j.user_id FROM link_archive_jobs j "
        "WHERE j.link_id = links.id AND j.user_id <> links.user_id"
    )


def downgrade() -> None:
    op.drop_column("links", "url_set_by")
