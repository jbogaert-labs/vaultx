#!/usr/bin/env bash
# Leak scan of the public repository. jbogaert-labs/vaultx is the source repository and public: what is
# in git is visible to everyone at once. Runs in CI on every PR and on main, and locally before a push.
#
# - no files that never belong in a public repository (.env, keys, notes for Claude, the design dossier
#   of October 2026: the former .publicignore, which applied to every publication);
# - no internal addresses or names (BLOCKED, the same regex as the organisation's shared workflow)
#   outside .release-allow. Strict: a line with an allowed form may contain nothing else that is
#   blocked;
# - gitleaks finds nothing in the files in git;
# - with --release <version>: CHANGELOG.md has a section "## [<version>]", README.md and LICENSE exist
#   (what release.yml and the release notes need).
#
# Usage: .github/scripts/leak-scan.sh [--release [version]]
#   GITLEAKS=/path/to/gitleaks uses your own gitleaks; otherwise the pinned version is downloaded.
set -euo pipefail

BLOCKED='(^|[^0-9])(10\.[0-9]{1,3}|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}|jbogaert\.be|pikaosz4|Jonasz1996'
GITLEAKS_VERSION=8.28.0
# Never in the repository (paths in git, as an extended regex). `git add` new files first.
FORBIDDEN='(^|/)\.env(\..*)?$|\.pem$|\.key$|(^|/)CLAUDE\.md$|^\.claude/|^[0-9]{2}-[a-z-]+\.md$|^\.publicignore$'
# Exceptions to FORBIDDEN: example files without real values.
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
  echo "ERROR: $*" >&2
  fail=1
}

# Release: version and changelog, like release.yml.
if [ -n "$release" ]; then
  [[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || problem "not a valid semver: $release"
  awk -v v="$release" '$0 ~ "^## \\[?"v"\\]?" {f=1; next} /^## /{if(f) exit} f' CHANGELOG.md >"$work/notes.md"
  [ -s "$work/notes.md" ] || problem "no section '## [$release]' in CHANGELOG.md"
  for f in README.md LICENSE; do [ -f "$f" ] || problem "$f is missing"; done
fi

# .release-allow: with grep -f an empty line lets everything through, and a comment line is a pattern too.
if [ -f .release-allow ] && grep -nE '^[[:space:]]*(#|$)' .release-allow >&2; then
  problem ".release-allow: no empty lines or comments (every line is a regex)"
fi

# What is in git (also added but not committed yet).
git ls-files -z --cached >"$work/files"
tr '\0' '\n' <"$work/files" | grep -E "$FORBIDDEN" | grep -vE "$FORBIDDEN_OK" >"$work/forbidden" || true
if [ -s "$work/forbidden" ]; then
  cat "$work/forbidden" >&2
  problem "files that don't belong in the public repository ($(wc -l <"$work/forbidden")): remove them from git"
fi

# Internal addresses and names. The lines of .release-allow and of this script don't count.
(xargs -0 -a "$work/files" grep -nIE "$BLOCKED" -- 2>/dev/null | grep -vE '^(\.release-allow|\.github/scripts/leak-scan\.sh):' || true) >"$work/hits"
if [ -f .release-allow ]; then
  (grep -vEf .release-allow "$work/hits" || true) >"$work/left"
  # Strict: remove the allowed forms from every line; whatever is still blocked counts.
  cp "$work/hits" "$work/stripped"
  while IFS= read -r pattern; do
    sed -E -i "s$(printf '\001')${pattern}$(printf '\001')$(printf '\001')g" "$work/stripped"
  done <.release-allow
  # Only the content after "file:line:" counts (a file name with a blocked form is no leak).
  awk -v re="$BLOCKED" '{ s = $0; sub(/^[^:]*:[0-9]+:/, "", s); if (s ~ re) print NR }' "$work/stripped" >"$work/mixed-lines"
  if [ -s "$work/mixed-lines" ]; then
    while IFS= read -r n; do sed -n "${n}p" "$work/hits"; done <"$work/mixed-lines" >>"$work/left"
  fi
else
  cp "$work/hits" "$work/left"
fi
if [ -s "$work/left" ]; then
  sort -u "$work/left" | head -50 >&2
  problem "internal addresses or names ($(sort -u "$work/left" | wc -l) lines): change them, or put the form in .release-allow"
fi

# Secrets: gitleaks on a copy of the files in git (not node_modules, builds or .env).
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
echo "Leak scan: $(find "$work/tree" -type f | wc -l) files"
"$gitleaks" dir "$work/tree" "${config[@]}" --redact --no-banner --exit-code 1 ||
  problem "gitleaks found possible secrets"

if [ "$fail" = 0 ]; then
  echo "Leak scan clean${release:+, ready for release $release}."
fi
exit "$fail"
