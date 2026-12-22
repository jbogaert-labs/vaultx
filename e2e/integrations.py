"""Turn on the plugins for Authentik, NPM and media, as an administrator does who starts using them.

On a new installation (every e2e test starts with an empty database) they wait until that connection
is set up; most of these tests set it up through the pages and API of the plugin itself.
"""

from __future__ import annotations

import psycopg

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


def enable_integrations(database_url: str) -> None:
    """After ``alembic upgrade head`` and before the backend starts."""
    with psycopg.connect(database_url.replace("+psycopg", "", 1), autocommit=True) as conn:
        for key in PLUGINS:
            conn.execute(
                "INSERT INTO plugin_states (key, enabled, updated_at) VALUES (%s, true, now()) "
                "ON CONFLICT (key) DO UPDATE SET enabled = true",
                (key,),
            )
