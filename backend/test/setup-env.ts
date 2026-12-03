import "reflect-metadata";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

// Tests run against TEST_DATABASE_URL (never the dev database) with jobs off,
// the in-memory email outbox, insecure cookies (plain-HTTP supertest) and fake RPC URLs.
if (existsSync(".env")) loadEnvFile(".env");
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required to run tests (see README)");

Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  SESSION_SECRET: process.env.SESSION_SECRET ?? "test-secret-test-secret-test-secret-test-secret-xx",
  COOKIE_SECURE: "false",
  JOBS_ENABLED: "false",
  LOG_LEVEL: "silent",
  EMAIL_PROVIDER: "log",
  MARKET_DATA_PROVIDER: "none",
  SWAP_PROVIDER: "none",
  ALLOW_MAINNET: "false",
  LOGIN_OTP_NEW_DEVICE: "true",
  APP_BASE_URL: "http://localhost:6969",
  CORS_ORIGINS: "http://localhost:6969",
  RPC_URLS_ETHEREUM_SEPOLIA: "https://rpc.invalid/sepolia",
  RPC_URLS_BASE_SEPOLIA: "https://rpc.invalid/base-sepolia",
  RPC_URLS_SOLANA_DEVNET: "https://rpc.invalid/solana-devnet",
  RPC_URLS_TRON_NILE: "https://rpc.invalid/tron-nile",
});
// Real public RPCs from the developer's .env must never be used by tests.
for (const k of Object.keys(process.env)) {
  if (k.startsWith("RPC_URLS_") && !["RPC_URLS_ETHEREUM_SEPOLIA", "RPC_URLS_BASE_SEPOLIA", "RPC_URLS_SOLANA_DEVNET", "RPC_URLS_TRON_NILE"].includes(k)) delete process.env[k];
}
