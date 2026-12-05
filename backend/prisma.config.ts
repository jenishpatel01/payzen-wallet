import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer loads .env automatically. Local dev uses ./.env (gitignored);
// CI/production inject real environment variables instead.
if (existsSync(".env")) loadEnvFile(".env");

// The CLI (migrate deploy/status/diff) prefers DIRECT_DATABASE_URL: a direct, non-pooled
// connection. Transaction-mode poolers (PgBouncer, Neon/Supabase "pooled" URLs) break
// migration advisory locks, so the app may use a pooled DATABASE_URL while migrations
// go direct. `prisma generate` needs no database, so a missing URL must not fail
// `npm ci` on a fresh clone or in CI; commands that connect report it themselves.
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node --import @swc-node/register/esm-register prisma/seed.ts",
  },
  ...(url ? { datasource: { url } } : {}),
});
