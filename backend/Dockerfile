# syntax=docker/dockerfile:1.7
#
# PAYZEN backend image. Targets:
#   runtime (default)  the API: production dependencies only, non-root, read-only app files
#   migrate            one-off release task: `prisma migrate deploy` + idempotent reference-data seed
#
#   docker build -t payzen-api ./backend
#   docker build -t payzen-migrate --target migrate ./backend
#
# No secrets are baked in: DATABASE_URL, SESSION_SECRET and provider keys are injected at run time.

# Base image pinned by digest, so a rebuild uses the image that was scanned (P7-09).
# Dependabot proposes updates (.github/dependabot.yml).

# ── deps: full dependency tree (dev deps are needed to compile and to run migrations) ──
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS deps
WORKDIR /app
ENV npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs `prisma generate`, which loads prisma.config.ts. The URL below is a
# syntactically valid placeholder for that step only: nothing connects to it and it is
# not present in any later stage.
RUN --mount=type=cache,target=/root/.npm \
    DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build npm ci

# ── build: compile TypeScript ──
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build npm run build

# ── migrate: release task, never serves traffic ──
FROM build AS migrate
# HOME=/tmp: the unprivileged user has no home directory; nothing here needs to persist.
ENV NODE_ENV=production HOME=/tmp
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin payzen
USER 10001
# Forward-only: applies committed, reviewed migrations, then upserts reference data.
# Never `migrate dev` or `migrate reset` here. Binaries are called directly (no npm/npx
# wrappers, which want a writable cache).
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node --import @swc-node/register/esm-register prisma/seed.ts"]

# ── prune: drop dev dependencies from the compiled tree ──
# @prisma/client lists the Prisma CLI as an optional peer, so a plain --omit=dev keeps the
# CLI and its tooling (Studio, an embedded Postgres, TypeScript, React; ~300 MB) in the API
# image. The API never runs it (migrations use the migrate target), so drop it from this
# stage's package.json first; prune then removes it as extraneous.
FROM build AS prune
RUN npm pkg delete devDependencies.prisma && npm prune --omit=dev --ignore-scripts

# ── runtime ──
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS runtime
# Release id (git SHA) baked in by CI: reported in logs and payzen_build_info, so a deploy
# can be verified as "this exact build is serving". Not a secret.
ARG RELEASE=""
ENV NODE_ENV=production RELEASE=${RELEASE}
WORKDIR /app
# npm/npx/corepack are not needed to run the API; removing them shrinks the image and its CVE surface.
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin payzen \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# Files stay owned by root: the API user can read but not modify its own code.
COPY --from=prune /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Migration folder names only: readiness reports "not ready" while any are unapplied.
COPY --from=build /app/prisma/migrations ./prisma/migrations
COPY package.json ./
USER 10001
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
