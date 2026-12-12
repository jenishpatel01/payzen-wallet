import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import { json } from "express";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppError, ErrorCode } from "./common/errors.js";
import type { Env } from "./config/env.js";
import { MetricsService } from "./infra/metrics.service.js";

export const API_PREFIX = "api/v1";

/** HTTP hardening + docs shared by main.ts and the integration tests. */
export function configureApp(app: INestApplication, env: Env, opts: { swagger?: boolean; logger?: boolean } = {}) {
  const express = app as NestExpressApplication;
  if (opts.logger !== false) app.useLogger(app.get(Logger));
  express.set("trust proxy", env.TRUST_PROXY);
  express.disable("x-powered-by");
  // First middleware, so request timing covers everything after it (including rejected requests).
  const metrics = app.get(MetricsService);
  if (metrics.enabled) app.use(metrics.httpMiddleware());

  app.use(
    helmet({
      // JSON API: no HTML except the Swagger UI, which needs its own inline assets.
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"], frameAncestors: ["'none'"] },
      },
      strictTransportSecurity: env.NODE_ENV === "production" ? { maxAge: 63_072_000, includeSubDomains: true, preload: true } : false,
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
  app.use(cookieParser());
  // Only JSON bodies, max 64 KB. Non-JSON unsafe requests are rejected (forces CORS preflight cross-site).
  // One exception to the size: a profile picture upload (base64, checked and re-encoded by AvatarService).
  // Parsed first, so the general parser below sees the body as already read.
  app.use(`/${API_PREFIX}/users/me/avatar`, json({ limit: "1500kb", strict: true }));
  express.useBodyParser("json", { limit: "64kb", strict: true });
  app.use((req: { method: string; headers: Record<string, string | undefined> }, _res: unknown, next: (e?: unknown) => void) => {
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const len = Number(req.headers["content-length"] ?? "0");
    const type = req.headers["content-type"] ?? "";
    if (unsafe && len > 0 && !type.startsWith("application/json"))
      return next(new AppError(415, ErrorCode.VALIDATION_FAILED, "Request bodies must be application/json"));
    next();
  });

  const origins = new Set([...env.CORS_ORIGINS, new URL(env.APP_BASE_URL).origin]);
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || origins.has(origin)),
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "Idempotency-Key", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
    maxAge: 600,
  });

  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();

  if (opts.swagger !== false && env.NODE_ENV !== "production") {
    const config = new DocumentBuilder()
      .setTitle("PAYZEN WALLET API")
      .setDescription(
        "Non-custodial wallet + payments API. The server never receives private keys or seed phrases; " +
          "transactions are prepared here, signed in the user's wallet, then verified and broadcast. " +
          "Unsafe requests need the X-CSRF-Token header (value of the pz_csrf cookie). " +
          "Responses are { data, meta? } or { error: { code, message, details?, requestId } }.",
      )
      .setVersion("1.0.0")
      .addCookieAuth(env.COOKIE_SECURE ? "__Host-pz_session" : "pz_session")
      .build();
    const doc = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup("api/docs", app, doc, { jsonDocumentUrl: "api/docs/openapi.json" });
  }
}
