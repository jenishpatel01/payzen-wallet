import "reflect-metadata";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

// Local development reads ./.env; deployed environments inject real variables.
if (process.env.NODE_ENV !== "production" && existsSync(".env")) loadEnvFile(".env");

const { NestFactory } = await import("@nestjs/core");
const { AppModule } = await import("./app.module.js");
const { configureApp } = await import("./bootstrap.js");
const { loadEnv } = await import("./config/env.js");

const env = loadEnv();
const app = await NestFactory.create(AppModule, { bufferLogs: true });
configureApp(app, env);
await app.listen(env.PORT, "0.0.0.0");
console.log(`PAYZEN API listening on :${env.PORT} (docs: /api/docs, mainnet ${env.ALLOW_MAINNET ? "ENABLED" : "disabled"})`);
