#!/bin/sh
# Makes the code readable for the service again. The self-update of 0.9.7 and older wrote new files
# readable for root only, so VaultX no longer started after it. vaultx.service runs this (as root)
# before every start; it changes nothing when the service can read its code. See docs/over-updates.md.
cd "${VAULTX_APP_DIR:-/opt/vaultx}" || exit 0
# The version file changes with every release.
if runuser -u "${VAULTX_SERVICE_USER:-vaultx}" -- sh -c 'test -r backend/app/__init__.py && { [ ! -d frontend/dist ] || test -r frontend/dist/index.html; }'; then
  exit 0
fi
echo "The service could not read its own code: restoring the permissions"
for path in backend frontend deploy docs extension obsidian-plugin venv CHANGELOG.md .git/HEAD .git/refs .git/packed-refs; do
  [ ! -e "$path" ] || chmod -R go+rX "$path"
done
