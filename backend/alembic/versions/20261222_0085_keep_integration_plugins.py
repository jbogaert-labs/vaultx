"""Keep the integration plugins on for existing installations

The plugins for Authentik, Nginx Proxy Manager and media start on only once that connection is set
up. An installation that already has accounts keeps what it had: each of them gets an explicit "on",
unless an administrator already chose a state or VAULTX_PLUGINS_DISABLED turns it off. A new
installation (no accounts yet) gets nothing and follows the new default.

Revision ID: 0085
Revises: 0084
Create Date: 2026-12-22 14:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.core.config import get_settings

revision: str = "0085"
down_revision: str | None = "0084"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PLUGINS = (
    "authentik",
    "npm",
    "ldap",
    "sso-migratie",
    "sso-beheer",
    "sso-plugins",
    "config-backup",
    "media-sync",
)


def upgrade() -> None:
    bind = op.get_bind()
    if not bind.execute(sa.text("SELECT EXISTS (SELECT 1 FROM users)")).scalar():
        return
    disabled = {k.strip() for k in get_settings().plugins_disabled}
    for key in PLUGINS:
        if key in disabled:
            continue
        bind.execute(
            sa.text(
                "INSERT INTO plugin_states (key, enabled, updated_at) VALUES (:key, true, now()) "
                "ON CONFLICT (key) DO NOTHING"
            ),
            {"key": key},
        )


def downgrade() -> None:
    # An explicit "on" is what older versions did by default: nothing to undo.
    pass
