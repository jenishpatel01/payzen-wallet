# PAYZEN backend container (not yet built in CI: Docker was not available on the
# development machine, so treat this file as a starting point and test it first).
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
RUN useradd --system --uid 10001 payzen
COPY --from=build --chown=payzen /app/node_modules ./node_modules
COPY --from=build --chown=payzen /app/dist ./dist
COPY --from=build --chown=payzen /app/prisma ./prisma
COPY --from=build --chown=payzen /app/package.json ./package.json
USER payzen
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/main.js"]
