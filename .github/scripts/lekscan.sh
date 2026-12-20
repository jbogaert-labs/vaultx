#!/usr/bin/env bash
# Lekscan van de publieke repo. jbogaert-labs/vaultx is de bronrepo én publiek: wat in git staat, is
# meteen voor iedereen zichtbaar. Draait in CI op elke PR en op main, en lokaal vóór een push.
#
# - geen bestanden die nooit in een publieke repo horen (.env, sleutels, notities voor Claude, het
#   ontwerpdossier van oktober 2026: de vroegere .publicignore, die bij elke publicatie gold);
# - geen interne adressen of namen (BLOCKED, dezelfde regex als de gedeelde workflow van de
#   organisatie) buiten .release-allow. Streng: op een regel met een toegestane vorm mag niets
#   anders geblokkeerds staan;
# - gitleaks vindt niets in de bestanden in git;
# - met --release <versie>: CHANGELOG.md heeft een sectie "## [<versie>]", README.md en LICENSE
#   bestaan (wat release.yml en de release-notes nodig hebben).
#
# Gebruik: .github/scripts/lekscan.sh [--release [versie]]
#   GITLEAKS=/pad/naar/gitleaks gebruikt een eigen gitleaks; anders wordt de vaste versie gehaald.
set -euo pipefail

BLOCKED='(^|[^0-9])(10\.[0-9]{1,3}|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}|jbogaert\.be|pikaosz4|Jonasz1996'
GITLEAKS_VERSION=8.28.0
# Nooit in de repo (paden in git, als extended regex). Nieuwe bestanden eerst `git add`en.
FORBIDDEN='(^|/)\.env(\..*)?$|\.pem$|\.key$|(^|/)CLAUDE\.md$|^\.claude/|^[0-9]{2}-[a-z-]+\.md$|^\.publicignore$'
# Uitzonderingen op FORBIDDEN: voorbeeldbestanden zonder echte waarden.
FORBIDDEN_OK='(^|/)\.env\.example$'

root=$(git rev-parse --show-toplevel)
cd "$root"
release=""
if [ "${1:-}" = "--release" ]; then
  release=${2:-$(sed -n 's/^__version__ = "\(.*\)"$/\1/p' backend/app/__init__.py)}
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
fail=0
problem() {
  echo "FOUT: $*" >&2
  fail=1
}

# Release: versie en changelog, zoals release.yml.
if [ -n "$release" ]; then
  [[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || problem "geen geldige semver: $release"
  awk -v v="$release" '$0 ~ "^## \\[?"v"\\]?" {f=1; next} /^## /{if(f) exit} f' CHANGELOG.md >"$work/notes.md"
  [ -s "$work/notes.md" ] || problem "geen sectie '## [$release]' in CHANGELOG.md"
  for f in README.md LICENSE; do [ -f "$f" ] || problem "$f ontbreekt"; done
fi

# .release-allow: een lege regel laat met grep -f alles door, een commentaarregel is ook een patroon.
if [ -f .release-allow ] && grep -nE '^[[:space:]]*(#|$)' .release-allow >&2; then
  problem ".release-allow: geen lege regels of commentaar (elke regel is een regex)"
fi

# Wat in git staat (ook nog niet gecommit, wel toegevoegd).
git ls-files -z --cached >"$work/files"
tr '\0' '\n' <"$work/files" | grep -E "$FORBIDDEN" | grep -vE "$FORBIDDEN_OK" >"$work/forbidden" || true
if [ -s "$work/forbidden" ]; then
  cat "$work/forbidden" >&2
  problem "bestanden die niet in de publieke repo horen ($(wc -l <"$work/forbidden")): haal ze uit git"
fi

# Interne adressen en namen. De regels van .release-allow en van dit script zelf tellen niet.
(xargs -0 -a "$work/files" grep -nIE "$BLOCKED" -- 2>/dev/null | grep -vE '^(\.release-allow|\.github/scripts/lekscan\.sh):' || true) >"$work/hits"
if [ -f .release-allow ]; then
  (grep -vEf .release-allow "$work/hits" || true) >"$work/left"
  # Streng: de toegestane vormen uit elke regel weghalen; wat dan nog geblokkeerd is, telt.
  cp "$work/hits" "$work/stripped"
  while IFS= read -r pattern; do
    sed -E -i "s$(printf '\001')${pattern}$(printf '\001')$(printf '\001')g" "$work/stripped"
  done <.release-allow
  # Enkel de inhoud na "bestand:regel:" telt (een bestandsnaam met een blokvorm is geen lek).
  awk -v re="$BLOCKED" '{ s = $0; sub(/^[^:]*:[0-9]+:/, "", s); if (s ~ re) print NR }' "$work/stripped" >"$work/mixed-lines"
  if [ -s "$work/mixed-lines" ]; then
    while IFS= read -r n; do sed -n "${n}p" "$work/hits"; done <"$work/mixed-lines" >>"$work/left"
  fi
else
  cp "$work/hits" "$work/left"
fi
if [ -s "$work/left" ]; then
  sort -u "$work/left" | head -50 >&2
  problem "interne adressen of namen ($(sort -u "$work/left" | wc -l) regels): pas aan, of zet de vorm in .release-allow"
fi

# Geheimen: gitleaks op een kopie van de bestanden in git (niet op node_modules, builds of .env).
gitleaks=${GITLEAKS:-$(command -v gitleaks || true)}
if [ -z "$gitleaks" ]; then
  curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" |
    tar -xz -C "$work" gitleaks
  gitleaks=$work/gitleaks
fi
mkdir -p "$work/tree"
xargs -0 -a "$work/files" tar -cf - --ignore-failed-read -- 2>/dev/null | tar -xf - -C "$work/tree"
config=()
if [ -f .gitleaks.toml ]; then
  cp .gitleaks.toml "$work/tree/.gitleaks.toml"
  config=(--config "$work/tree/.gitleaks.toml")
fi
echo "Lekscan: $(find "$work/tree" -type f | wc -l) bestanden"
"$gitleaks" dir "$work/tree" "${config[@]}" --redact --no-banner --exit-code 1 ||
  problem "gitleaks vond mogelijke geheimen"

if [ "$fail" = 0 ]; then
  echo "Lekscan in orde${release:+, klaar voor release $release}."
fi
exit "$fail"
