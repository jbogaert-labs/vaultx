# Een release maken (publieke release)

Versies volgen [semver](https://semver.org): `MAJOR.MINOR.PATCH` (bv. `0.9.0`). Sinds 20/12/2026 is
`jbogaert-labs/vaultx` de bronrepo: alle ontwikkeling gebeurt hier, in PR's naar `main`, met CI.
Deze repo is publiek: alles wat in git staat, is meteen voor iedereen zichtbaar. De vroegere
ontwikkelrepo is een archief; er is geen aparte export of publicatieworkflow meer. De eigenaar
publiceert de release zelf in de webinterface van GitHub; geen workflow maakt of wijzigt een release.

## Stappen

1. **Versie**: dezelfde in `backend/app/__init__.py` (`__version__`), `backend/pyproject.toml` en
   `frontend/package.json`, in een PR.
2. **Release-notes**: een sectie `## [0.9.0] - <datum>` bovenaan `CHANGELOG.md`, in het Engels,
   met `###` voor kopjes erin (een `##` sluit de sectie af). Dezelfde tekst komt in de
   beschrijving van de release.
3. **Controle**: `.github/scripts/lekscan.sh --release` (CI draait het op elke PR en op `main`):
   de changelog-sectie van de huidige versie en de lekscan hieronder.
4. **Release**: *Releases > Draft a new release*, nieuwe tag `v0.9.0` op `main`, titel
   `VaultX v0.9.0`, de sectie uit `CHANGELOG.md` als beschrijving, en *Publish release*. Een
   pre-release (`1.0.0-rc.1`, of het vakje *Set as a pre-release*) krijgt geen `:latest`.
5. **Images en docs**: `.github/workflows/release.yml` controleert dat de tag gelijk is aan
   `__version__`, bouwt `ghcr.io/jbogaert-labs/vaultx-backend` en `-web` (amd64 en arm64; tags
   `v0.9.0`, `0.9.0`, `0.9` en `latest`, met een herkomstattest) en zet de documentatiesite op
   GitHub Pages (de gedeelde workflow *public-release.yml*).

Eenmalig in de repo: de GHCR-pakketten op *Public* (Packages > package settings), anders kan
`docker pull` niet zonder login; Pages met bron *GitHub Actions*, en in de omgeving *github-pages*
een regel die tags `v*` toelaat (een release draait op de tag, niet op `main`); private
vulnerability reporting aan (Settings > Security, zie `SECURITY.md`). De variabele
`INTERNAL_HOST_PATTERNS` houdt de CI-controle op interne hostnamen bij; de secrets
`AMO_JWT_ISSUER` en `AMO_JWT_SECRET` zijn voor het ondertekenen van de Firefox-versie van de
Invuller (workflow *Invuller ondertekenen voor Firefox*).

*Over & updates* in elke installatie toont de nieuwe release na *Op updates controleren*
(`VAULTX_UPDATES_REPO`, standaard deze repo).

## Lekscan

Omdat de bronrepo publiek is, weigert `.github/scripts/lekscan.sh` (CI, job *deploy-scripts*) elke
PR met:

- bestanden die nooit in een publieke repo horen: `.env` en `.env.*` (behalve `.env.example`),
  `*.pem`, `*.key`, `CLAUDE.md`, `.claude/`, het ontwerpdossier (`NN-naam.md` in de root) en
  `.publicignore` (wat vroeger bij het publiceren wegviel, mag nu niet in git staan);
- interne IP-adressen (`10.x`, `172.16-31.x`, `192.168.x`), de domeinnaam en de GitHub-naam van de
  eigenaar. Bewuste uitzonderingen in `.release-allow`: één regex per regel, zonder commentaar of
  lege regels (een lege regel laat alles door). Nu: `docs.jbogaert.be` (de documentatiesite), de
  voorbeeldadressen `192.168.0.x` en `192.168.1.x`, `10.0.0.x`, `172.16.0.x` en `172.17.0.x`, en
  de sponsorlink. Op een regel met een toegestane vorm mag niets anders staan dat de scan weigert;
- wat gitleaks als geheim ziet. Uitzonderingen in `.gitleaks.toml`: verzonnen testwaarden, exact;
  of `gitleaks:allow` in een commentaar op de regel.

Gebruik in nieuwe code, tests en docs `example.com` en die voorbeeldadressen. Lokaal vóór een push:
`.github/scripts/lekscan.sh` (nieuwe bestanden eerst `git add`en). Een geheim dat toch op GitHub
belandde, is uitgelekt: trek het in, ook als de commit daarna verdwijnt.

## Installeren in één regel

`docs/install.sh` (Linux) en `docs/install.ps1` (Windows) staan op de documentatiesite:

    curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash
    irm https://docs.jbogaert.be/vaultx/install.ps1 | iex

Ze halen `compose.yaml` uit de root van `main` (houd dat bestand dus bruikbaar met de images van
de laatste release) en zetten in een nieuwe `.env` `VAULTX_VERSION=latest`: dezelfde opdracht
opnieuw uitvoeren werkt bij naar de nieuwste release. De minimum- en aanbevolen waarden staan
bovenaan beide scripts; houd de tabel in `README.md`, `README.nl.md` en `docs/install(.nl).md`
gelijk als je ze aanpast. `install.sh` moet slagen voor `shellcheck -S warning` (CI en de
workflow *Docs site*). Lokaal testen zonder gepubliceerde images: bouw ze, zet ze in een eigen
registry en geef `VAULTX_IMAGE=localhost:5000/vaultx` en
`VAULTX_COMPOSE_URL=file://$PWD/compose.yaml` mee.

## Schermafbeeldingen en demo-GIF

`e2e/demo_media.py` start VaultX met een lege testdatabase en verzonnen demodata (gebruiker *Alex
Demo*, items voor `example.com`, voorbeeldnotities, links) en schrijft
`docs/assets/screenshots/{en,nl}/*.png` en met `--gif` ook `demo.gif` (ffmpeg nodig). De README
gebruikt `dashboard`, `my-apps`, `vault`, `sso-overview` en `browser-extensions`, de docs-site ook
`demo.gif` (een rondleiding langs de pagina's die al in het Engels staan). Het SSO-overzicht en
Mijn apps lezen een nep-Authentik (de testversie over HTTP). Draai het opnieuw na een vertaalde
pagina of een zichtbare wijziging en commit het resultaat:

    cd frontend && npm run build && cd ..
    VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx_e2e \
      python e2e/demo_media.py --gif

CI draait het script ook (zonder GIF), zodat het niet stilletjes stukgaat.

## Documentatiesite

`docs/` met `mkdocs.yml` in de root: Engels `pagina.md`, Nederlands `pagina.nl.md`, thema material
en `mkdocs-static-i18n`. Enkel de pagina's in `exclude_docs` (met `!`) en de installatiescripts
komen op de site; de Nederlandse handleidingen in `docs/` blijven in de repo. De release-workflow
bouwt de site met de gedeelde workflow *public-release.yml* en zet ze op
GitHub Pages (https://docs.jbogaert.be/vaultx/). Een wijziging aan de site of aan de
installatiescripts staat dus pas online na de volgende release. Deze repo heeft enkel een
bouwcontrole (`mkdocs build --strict`) in de workflow *Docs site*. Lokaal:
`pip install -r docs/requirements.txt && mkdocs serve`.

## Licentie

**AGPL-3.0-only**, gekozen door de eigenaar op 13/12/2026. `LICENSE` is de officiële tekst van
gnu.org; `backend/pyproject.toml`, `frontend/package.json` en `obsidian-plugin/package.json`
noemen dezelfde SPDX-code. Met AGPL moet wie een aangepaste versie als netwerkdienst aanbiedt, die
wijzigingen ook delen; zelf hosten, aanpassen en gebruiken blijft vrij.
