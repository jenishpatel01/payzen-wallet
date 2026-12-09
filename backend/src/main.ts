import "reflect-metadata";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { loadEnvFile } from "node:process";

// Local development reads ./.env; deployed environments inject real variables.
if (process.env.NODE_ENV !== "production" && existsSync(".env")) loadEnvFile(".env");

const { NestFactory } = await import("@nestjs/core");
const { Logger } = await import("nestjs-pino");
const { AppModule } = await import("./app.module.js");
const { configureApp } = await import("./bootstrap.js");
const { loadEnv } = await import("./config/env.js");

const env = loadEnv();
const app = await NestFactory.create(AppModule, { bufferLogs: true });
configureApp(app, env);

// Slow-client protection and load-balancer compatibility. keepAliveTimeout must exceed the
// balancer's idle timeout (commonly 60 s), or it reuses a socket Node just closed (sporadic 502s).
const server = app.getHttpServer() as Server;
server.requestTimeout = env.HTTP_REQUEST_TIMEOUT_MS;
server.keepAliveTimeout = env.HTTP_KEEPALIVE_TIMEOUT_MS;
server.headersTimeout = Math.min(env.HTTP_KEEPALIVE_TIMEOUT_MS + 1_000, env.HTTP_REQUEST_TIMEOUT_MS);

// Graceful shutdown is Nest's (enableShutdownHooks): readiness → 503, drain, stop jobs,
// close the server, close the database pool. This timer is the backstop if anything hangs.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    setTimeout(() => {
      console.error(`Graceful shutdown exceeded ${env.SHUTDOWN_TIMEOUT_MS} ms; exiting`);
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS).unref();
  });
}

await app.listen(env.PORT, "0.0.0.0");
app.get(Logger).log(`PAYZEN API listening on :${env.PORT} (env ${env.APP_ENV}, docs ${env.NODE_ENV === "production" ? "off" : "/api/docs"}, mainnet ${env.ALLOW_MAINNET ? "ENABLED" : "disabled"}${env.TRANSACTIONS_PAUSED ? ", transactions PAUSED" : ""})`, "Bootstrap");
