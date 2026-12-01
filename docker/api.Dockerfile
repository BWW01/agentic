# syntax=docker/dockerfile:1
# AgentStudio api (M0-T9). Bun runs the TypeScript sources directly; no build step.
# Build context: the repo root (see `.dockerignore`, an allowlist without `.env`).
FROM oven/bun:1.4.5-slim

WORKDIR /app
ENV NODE_ENV=production

# Dependencies first (cached layer). Every workspace manifest is copied so that the lockfile
# matches; only the api and its workspace dependencies are installed, without devDependencies.
COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/runner/package.json apps/runner/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile --production --filter '@agent-studio/api...'

COPY packages/shared/src packages/shared/src
COPY packages/db/src packages/db/src
COPY packages/db/migrations packages/db/migrations
COPY apps/api/src apps/api/src

# The image's unprivileged user; the files stay root-owned and read-only for it.
USER bun
EXPOSE 3001

# Migrate (serialized by an advisory lock), then replace the shell with the server, so the
# SIGTERM from `docker stop` reaches Bun directly.
CMD ["sh", "-c", "bun packages/db/src/migrate.ts && exec bun apps/api/src/index.ts"]
