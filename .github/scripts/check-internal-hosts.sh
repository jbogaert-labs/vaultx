#!/usr/bin/env bash
# No internal host names or IP addresses of a private network in the repository (public release).
# Examples use example.com and 192.168.1.x. Which names are internal is not in the repository itself:
# the patterns (regex, separated by |) come from the repository variable INTERNAL_HOST_PATTERNS
# (Settings > Secrets and variables > Actions > Variables), in CI as VAULTX_INTERNAL_PATTERNS.
# Public and therefore allowed, even when a pattern matches them: the documentation site and the
# GitHub organisation of the public release (install commands, README, docs).
set -euo pipefail
cd "$(dirname "$0")/../.."
pattern=${VAULTX_INTERNAL_PATTERNS:-}
public='docs[.]jbogaert[.]be|jbogaert-labs'
if [ -z "$pattern" ]; then
  echo "No patterns set (repository variable INTERNAL_HOST_PATTERNS); nothing to check."
  exit 0
fi
hits=$(git grep -nIE "$pattern" -- . ':!*package-lock.json' ':!.github/scripts/check-internal-hosts.sh' |
  sed -E "s/$public//g" | grep -E "$pattern" || true)
if [ -n "$hits" ]; then
  printf '%s\n' "$hits"
  echo "::error::Internal host names or IP addresses found (see above). Use example.com or 192.168.1.x, or make it configurable."
  exit 1
fi
echo "No internal host names or IP addresses found."
