# Making a release (public release)

Versions follow [semver](https://semver.org): `MAJOR.MINOR.PATCH` (e.g. `0.9.0`). Since 20/12/2026
`jbogaert-labs/vaultx` is the source repository: all development happens here, in PRs to `main`, with
CI. This repository is public: everything in git is visible to everyone at once. The former
development repository is an archive; there is no separate export or publication workflow anymore.
The owner publishes the release in GitHub's web interface; no workflow creates or changes a release.

## Steps

1. **Version**: the same in `backend/app/__init__.py` (`__version__`), `backend/pyproject.toml` and
   `frontend/package.json`, in a PR.
2. **Release notes**: a section `## [0.9.0] - <date>` at the top of `CHANGELOG.md`, in English, with
   `###` for headings inside it (a `##` ends the section). The same text goes into the release
   description.
3. **Check**: `.github/scripts/leak-scan.sh --release` (CI runs it on every PR and on `main`): the
   changelog section of the current version and the leak scan below.
4. **Release**: *Releases > Draft a new release*, new tag `v0.9.0` on `main`, title `Vault-X v0.9.0`,
   the section from `CHANGELOG.md` as description, and *Publish release*. A pre-release
   (`1.0.0-rc.1`, or the *Set as a pre-release* box) does not get `:latest`.
5. **Images and docs**: `.github/workflows/release.yml` checks that the tag equals `__version__`,
   builds `ghcr.io/jbogaert-labs/vaultx-backend` and `-web` (amd64 and arm64; tags `v0.9.0`, `0.9.0`,
   `0.9` and `latest`, with a provenance attestation) and puts the documentation site on GitHub
   Pages. If a job fails, *Re-run failed jobs* on that run is enough; the jobs that passed are left alone.

Once in the repository: the GHCR packages set to *Public* (Packages > package settings), otherwise
`docker pull` needs a login; Pages with source *GitHub Actions*, and in the environment
*github-pages* a rule that allows tags `v*` (a release runs on the tag, not on `main`); private
vulnerability reporting on (Settings > Security, see `SECURITY.md`). The variable
`INTERNAL_HOST_PATTERNS` holds CI's check for internal host names; the secrets `AMO_JWT_ISSUER` and
`AMO_JWT_SECRET` are for signing the Firefox version of the Invuller (workflow *Sign Invuller for
Firefox*).

*About & updates* in every installation shows the new release after *Check for updates*
(`VAULTX_UPDATES_REPO`, this repository by default).

## Leak scan

Because the source repository is public, `.github/scripts/leak-scan.sh` (CI, job *deploy-scripts*)
refuses every PR with:

- files that never belong in a public repository: `.env` and `.env.*` (except `.env.example`),
  `*.pem`, `*.key`, `CLAUDE.md`, `.claude/`, the design dossier (`NN-name.md` in the root) and
  `.publicignore` (what used to be left out when publishing may not be in git now);
- internal IP addresses (`10.x`, `172.16-31.x`, `192.168.x`), the owner's domain name and GitHub
  name. Deliberate exceptions in `.release-allow`: one regex per line, without comments or empty
  lines (an empty line lets everything through). Now: `docs.jbogaert.be` (the documentation site),
  the example addresses `192.168.0.x` and `192.168.1.x`, `10.0.0.x`, `172.16.0.x` and `172.17.0.x`,
  and the sponsor link. A line with an allowed form may contain nothing else the scan refuses;
- what gitleaks sees as a secret. Exceptions in `.gitleaks.toml`: made-up test values, exact; or
  `gitleaks:allow` in a comment on the line.

Use `example.com` and those example addresses in new code, tests and docs, or the documentation
range `203.0.113.x`. Locally before a push: `.github/scripts/leak-scan.sh` (`git add` new files
first). A secret that still reached GitHub has leaked: revoke it, even if the commit disappears
later.

## One-line install

`docs/install.sh` (Linux) and `docs/install.ps1` (Windows) are on the documentation site:

    curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash
    irm https://docs.jbogaert.be/vaultx/install.ps1 | iex

They fetch `compose.yaml` from the root of `main` (so keep that file usable with the images of the
latest release) and set `VAULTX_VERSION=latest` in a new `.env`: running the same command again
updates to the newest release. The minimum and recommended values are at the top of both scripts;
keep the table in `README.md`, `README.nl.md` and `docs/install(.nl).md` equal when you change them.
`install.sh` must pass `shellcheck -S warning` (CI and the workflow *Docs site*). To test locally
without published images: build them, push them to your own registry and pass
`VAULTX_IMAGE=localhost:5000/vaultx` and `VAULTX_COMPOSE_URL=file://$PWD/compose.yaml`.

## Screenshots and demo GIF

`e2e/demo_media.py` starts Vault-X with an empty test database and made-up demo data (user *Alex
Demo*, items for `example.com`, sample notes, links) and writes `docs/assets/screenshots/{en,nl}/*.png`
and with `--gif` also `demo.gif` (needs ffmpeg). The README uses `dashboard`, `my-apps`, `vault`,
`sso-overview` and `browser-extensions`, the docs site also `demo.gif`. The SSO overview and My apps
read a fake Authentik (the test version over HTTP). Run it again after a visible change and commit
the result:

    cd frontend && npm run build && cd ..
    VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx_e2e \
      python e2e/demo_media.py --gif

CI runs the script too (without the GIF), so it doesn't break silently.

## Documentation site

`docs/` with `mkdocs.yml` in the root: English `page.md`, Dutch `page.nl.md`, theme material and
`mkdocs-static-i18n`. Only the pages in `exclude_docs` (with `!`) and the install scripts go on the
site; the other guides in `docs/` stay in the repository. The release workflow builds the site and puts it on GitHub Pages
(https://docs.jbogaert.be/vaultx/). A change to the site or the install scripts is therefore only
online after the next release. This repository only has a build check (`mkdocs build --strict`) in
the workflow *Docs site*. Locally: `pip install -r docs/requirements.txt && mkdocs serve`.

## License

**AGPL-3.0-only**, chosen by the owner on 13/12/2026. `LICENSE` is the official text from gnu.org;
`backend/pyproject.toml`, `frontend/package.json` and `obsidian-plugin/package.json` name the same
SPDX code. With the AGPL, whoever offers a modified version as a network service must share those
changes too; self-hosting, changing and using stays free.
