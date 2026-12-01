# syntax=docker/dockerfile:1
# AgentStudio web (M0-T9): `nuxi generate` (SPA, static files), served by Caddy.
# Build context: the repo root (see `.dockerignore`, an allowlist without `.env`).
FROM oven/bun:1.4.5-slim AS build

WORKDIR /app
COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/runner/package.json apps/runner/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile --filter '@agent-studio/web...'

COPY packages/shared/src packages/shared/src
COPY packages/db/src packages/db/src
COPY apps/web apps/web
COPY scripts/csp-header.ts scripts/
RUN cd apps/web && bunx --bun nuxi generate
# The CSP allows the generated inline script by hash (it changes with every build).
RUN bun scripts/csp-header.ts apps/web/.output/public > /tmp/csp.caddy

# Same image as the `caddy` service (no extra base image to trust and update).
FROM caddy:2.11-alpine
COPY docker/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /tmp/csp.caddy /etc/caddy/csp.caddy
COPY --from=build /app/apps/web/.output/public /srv
EXPOSE 8080
