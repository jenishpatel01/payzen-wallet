# syntax=docker/dockerfile:1.7
#
# PAYZEN web app (Next.js standalone server), for self-hosting or local Compose.
# Vercel does not use this file.
#
#   docker build -t payzen-web \
#     --build-arg NEXT_PUBLIC_PAYZEN_BACKEND=1 \
#     --build-arg PAYZEN_API_ORIGIN=http://api:4000 \
#     ./frontend
#
# Build arguments are PUBLIC configuration, never secrets:
#   NEXT_PUBLIC_* values are compiled into browser JavaScript, and PAYZEN_API_ORIGIN
#   is compiled into the routing manifest (Next evaluates rewrites() at build time),
#   so the API origin is fixed per image. Server-only secrets such as COINGECKO_API_KEY
#   are read at run time: pass them to `docker run`, not to the build.

# Base image pinned by digest, so a rebuild uses the image that was scanned (P7-09).
# Dependabot proposes updates (.github/dependabot.yml).

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS deps
WORKDIR /app
ENV npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
ARG NEXT_PUBLIC_PAYZEN_BACKEND=""
ARG NEXT_PUBLIC_ONRAMP_PROVIDER=""
ARG PAYZEN_API_ORIGIN=""
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone \
    NEXT_PUBLIC_PAYZEN_BACKEND=${NEXT_PUBLIC_PAYZEN_BACKEND} \
    NEXT_PUBLIC_ONRAMP_PROVIDER=${NEXT_PUBLIC_ONRAMP_PROVIDER} \
    PAYZEN_API_ORIGIN=${PAYZEN_API_ORIGIN}
COPY . .
RUN npm run build

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin payzen \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Next writes its image-optimisation cache here at run time; everything else stays root-owned.
RUN mkdir -p .next/cache && chown 10001 .next/cache
USER 10001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
