# Developing Vault-X

Building it yourself, the repository structure, developing and testing, and the main design
choices. Used to be in README.nl.md. Short version: [CONTRIBUTING.md](../CONTRIBUTING.md).

## Building it yourself with Docker Compose

Installing with the images of a release: see [Install](install.md). Building from source:

```bash
cp docker/env.example docker/.env      # fill in the database password, secret key and Authentik
docker compose -f docker/docker-compose.yml up -d --build
curl http://localhost:8080/health
```

Put Nginx Proxy Manager in front of port 8080. The Authentik side is in
[authentik.md](authentik.md), the NPM connection in [npm.md](npm.md). Without Docker:
[debian-ct.md](debian-ct.md). Backup and restore: [backup.md](backup.md). As a ClusterForge cluster
(updating, rolling back, backup): [clusterforge.md](clusterforge.md), config of NPM and Authentik:
[config-export.md](config-export.md).

## Structure

```
backend/
  app/
    api/            routers: health, auth (OIDC), v1 (me, vault, users, organizations, audit, catalog, npm),
                    bitwarden (/identity and /api for Bitwarden clients)
    core/           config, database, errors, request context
    models/         SQLAlchemy 2 models
    repositories/   data access, no business rules
    schemas/        Pydantic models for the API
    services/       business logic, authorization, transactions, audit
    main.py
  alembic/          migrations
  tests/            pytest against PostgreSQL + a fake OIDC provider over HTTP
frontend/           React 19 + Vite + TanStack Query
docker/             Dockerfiles, Compose, nginx, local Authentik with blueprint
deploy/debian/      systemd unit, nginx site, update and backup script for a Debian container
e2e/                browser test against real Authentik, connector test against real NPM,
                    Bitwarden CLI against the vault
docs/               Authentik, NPM, automatic login, publishing apps, Bitwarden clients,
                    notes, Debian install, backup
```

## Developing

Backend (Python 3.13, like CI and the Docker image, and a PostgreSQL database):

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
export VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx
alembic upgrade head
uvicorn app.main:app --reload            # with the VAULTX_OIDC_* and VAULTX_SECRET_KEY variables set

# tests: a separate database, emptied before every test
VAULTX_TEST_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx_test pytest
ruff check . && ruff format --check .
```

A `DeprecationWarning` from our own code (`app`, `tests`) makes a test fail (`pytest.ini`), just like
two routes with the same operationId in the OpenAPI: so you see at the first test that a library
deprecates something, not only once it is gone.

Frontend:

```bash
cd frontend
npm ci
npm run dev        # http://localhost:5173, proxies /api and /auth to :8000
npm run build
npm run budget     # after the build: limit on the first download and per page (gzip); Mermaid, KaTeX,
                   # Cytoscape, elk and highlight.js may only load through import()
```

Local Authentik with test users (`alice` is an administrator, `bob` a regular member): see
[e2e/README.md](../e2e/README.md).

## Main design choices in phase 0

- **Sessions are server-side.** The cookie holds a random token; the database only keeps its
  SHA-256. So a session can be revoked (by the user, an administrator, deactivation or Authentik).
- **CSRF**: cookies are `HttpOnly`, `SameSite=Lax`, and every changing request with cookie
  authentication must carry the header `X-VaultX-CSRF: 1`.
- **Tokens**: only asymmetrically signed ID and access tokens, with checks on issuer, audience, nonce
  and expiry. The JWKS is refreshed on an unknown key.
- **Audit**: every change writes an audit row in the same transaction. A database trigger forbids
  `UPDATE`, `DELETE` and `TRUNCATE` on the audit table; `/api/v1/audit/verify` recomputes the hash
  chain. Signed checkpoints outside the database (KB-26 in the dossier) follow later.
- **Tenancy**: through a composite foreign key a team membership can only point to a team of the same
  organization; an organization always keeps at least one owner.
