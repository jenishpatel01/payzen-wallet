import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

// Prisma 7 no longer loads .env automatically. Local dev uses ./.env (gitignored);
// CI/production inject real environment variables instead.
if (existsSync(".env")) loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node --import @swc-node/register/esm-register prisma/seed.ts",
  },
  datasource: { url: env("DATABASE_URL") },
});
