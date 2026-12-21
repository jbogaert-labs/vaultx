# VaultX admin UI (React/Vite) + nginx die ook de backend proxyt.
#   docker build -f docker/frontend.Dockerfile -t vaultx-web .
FROM node:26-alpine AS build
# Dezelfde mappen als in de repo: vite.config.ts bouwt ../obsidian-plugin (VaultX Sync, die
# ../../frontend/src/vault/crypto importeert) en pakt ../extension in (VaultX Invuller, met
# ../LICENSE erbij).
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
# --ignore-scripts: install scripts of dependencies never run during the build (it needs none).
RUN npm ci --ignore-scripts
COPY frontend/ ./
COPY obsidian-plugin/ /src/obsidian-plugin/
COPY extension/ /src/extension/
COPY LICENSE /src/LICENSE
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine
# The upstream image is only rebuilt on nginx releases, so it can lag behind Alpine security
# fixes (OpenSSL, musl, busybox, libxml2, ...). Apply them at build time.
USER root
RUN apk upgrade --no-cache
COPY docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/frontend/dist /usr/share/nginx/html
ENV VAULTX_BACKEND=backend:8000
# Same unprivileged user as the base image (uid 101), stated explicitly.
USER 101
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
