#!/usr/bin/env bash
# Runs in CI's nginx container (job docker) with VaultX's Debian site
# (deploy/debian/nginx-vaultx.conf as /etc/nginx/conf.d/default.conf and deploy/debian in $1).
# Checks the redirect to https, no own HSTS, Permissions-Policy, security.txt (security bundle 13/12)
# and compression only on /assets/ (pentest 14/12): first without a certificate (then never redirect),
# then with the one from tls-cert.sh.
set -euo pipefail

src=${1:-/src}
dist=/opt/vaultx/frontend/dist
proxied=(-H "X-Forwarded-Proto: https" -H "X-Forwarded-For: 203.0.113.7")

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}
# "<status> <Location>", without following a redirect.
probe() { curl -sk -o /dev/null -w '%{http_code} %{redirect_url}' "$@"; }
# Does nginx answer with a certificate on 443?
cert_ok() {
  local out
  out=$(echo | openssl s_client -connect 127.0.0.1:443 2>/dev/null || true)
  [[ $out == *"BEGIN CERTIFICATE"* ]]
}
# The value of one header (empty if missing); then the curl arguments.
header() {
  local name=$1
  shift
  curl -sk -D - -o /dev/null "$@" | tr -d '\r' | sed -n "s/^${name}: //Ip" | head -n 1
}

mkdir -p "$dist/.well-known" "$dist/assets"
echo '<!doctype html><title>VaultX</title>' >"$dist/index.html"
for i in $(seq 1 200); do echo "console.log($i)"; done >"$dist/assets/app.js"
printf 'Contact: https://example.com/\n' >"$dist/.well-known/security.txt"

nginx -t
nginx
got=$(probe http://127.0.0.1/)
[ "$got" = "200 " ] || fail "without a certificate http should just answer, got: $got"
echo "without a certificate: no redirect"

VAULTX_TLS_NO_RELOAD=1 bash "$src/tls-cert.sh" >/dev/null
nginx -t
# Restart instead of reload: after a reload the old workers still answer requests with the old config
# for a moment (without a certificate, so 200 on http), and then this test sometimes fails.
nginx -s quit
for _ in $(seq 1 100); do
  pgrep -x nginx >/dev/null || break
  sleep 0.1
done
pgrep -x nginx >/dev/null && fail "nginx does not stop"
nginx
for _ in $(seq 1 50); do
  cert_ok && break
  sleep 0.1
done
cert_ok || fail "no https on 443"
echo "https on 443 answers"

# A page of the web app directly over http: to https on the same address, with the query.
got=$(probe 'http://127.0.0.1/login?lokaal=1')
[ "$got" = "301 https://127.0.0.1/login?lokaal=1" ] || fail "http page: $got"
got=$(probe -I http://127.0.0.1/assets/app.js)
[ "${got%% *}" = 301 ] || fail "HEAD /assets: $got"
# Through a proxy (NPM always sends X-Forwarded-Proto and -For): never redirect.
got=$(probe "${proxied[@]}" http://127.0.0.1/)
[ "$got" = "200 " ] || fail "through a proxy: $got"
# Apps and health checks: never redirect (no backend in this test, so 502), no POST either.
for path in /api/v1/me /api /identity/connect/token /health/ready '/health?x=1' /icons/example.com/icon.png /notifications/hub; do
  got=$(probe "http://127.0.0.1$path")
  [ "${got%% *}" != 301 ] || fail "$path was redirected"
done
got=$(probe -X POST http://127.0.0.1/auth/password)
[ "${got%% *}" != 301 ] || fail "a POST was redirected"
# A path that only starts with the name of an API path is a page of the web app.
got=$(probe http://127.0.0.1/apiary)
[ "${got%% *}" = 301 ] || fail "/apiary should redirect: $got"
echo "redirect to https is right"

# No HSTS from VaultX itself (pentest 14/12): the proxy in front sets it (NPM, or ClusterForge
# centrally), otherwise the browser gets two headers.
for url in https://127.0.0.1/ https://127.0.0.1/assets/app.js https://127.0.0.1/health/ready; do
  [ -z "$(header strict-transport-security "$url")" ] || fail "HSTS from VaultX itself on $url"
done
[ -z "$(header strict-transport-security "${proxied[@]}" http://127.0.0.1/)" ] || fail "HSTS through a proxy"
echo "no HSTS from VaultX itself"

policy=$(header permissions-policy https://127.0.0.1/)
case "$policy" in *"camera=()"*"microphone=()"*) ;; *) fail "Permissions-Policy: '$policy'" ;; esac
type=$(header content-type https://127.0.0.1/.well-known/security.txt)
[ "$type" = "text/plain; charset=utf-8" ] || fail "security.txt: '$type'"
echo "Permissions-Policy and security.txt are right"

# BREACH (pentest 14/12): only the static files compressed, never a page of the web app.
gz=(-H "Accept-Encoding: gzip, br")
[ -z "$(header content-encoding "${gz[@]}" https://127.0.0.1/)" ] || fail "the web app page is compressed"
[ -z "$(header content-encoding "${gz[@]}" https://127.0.0.1/login)" ] || fail "a page is compressed"
[ "$(header content-encoding "${gz[@]}" https://127.0.0.1/assets/app.js)" = gzip ] || fail "/assets/ not compressed"
case "$(header cache-control https://127.0.0.1/)" in *no-transform*) ;; *) fail "no no-transform on the page" ;; esac
echo "compression only on the static files"
