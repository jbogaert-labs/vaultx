#!/usr/bin/env bash
# Start Nginx Proxy Manager for the e2e jobs of CI (npm-e2e and authentik-e2e, backlog 235).
#
# NPM gets port 81 (admin), 8080 (http) and 8443 (https) of the runner, not 80 and 443: those were
# taken now and then ("failed to bind host port for 0.0.0.0:443 ... address already in use") and then
# authentik-e2e failed before the test. The e2e scripts get --http-port 8080 --https-port 8443; the
# browser keeps using plain URLs (resolver_rules in e2e/authentik_npm_e2e.py).
#
# If the container does not start, this shows who listens on those ports and tries twice more. If NPM
# does not answer on /api/ after three minutes, the step fails with the container's log.
set -u

IMAGE="docker.io/jc21/nginx-proxy-manager:2.16.0"

for attempt in 1 2 3; do
  if docker run -d --name npm -p 81:81 -p 8080:80 -p 8443:443 \
    -v npmdata:/data -v npmle:/etc/letsencrypt "$IMAGE"; then
    for _ in $(seq 1 60); do
      if curl -sf http://localhost:81/api/ >/dev/null; then
        echo "NPM answers on http://localhost:81 (http on 8080, https on 8443)"
        exit 0
      fi
      sleep 3
    done
    echo "::error::NPM does not answer on http://localhost:81/api/"
    docker logs npm 2>&1 | tail -40
    exit 1
  fi
  echo "::warning::NPM container did not start (attempt $attempt of 3). Who listens on 81, 8080 or 8443:"
  sudo ss -ltnp | awk 'NR == 1 || /:(81|8080|8443) /' || true
  docker ps -a --format '{{.Names}}  {{.Status}}  {{.Ports}}' || true
  docker rm -f npm >/dev/null 2>&1 || true
  sleep $((attempt * 10))
done

echo "::error::NPM container does not start: a port of the runner stays taken (see above)"
exit 1
