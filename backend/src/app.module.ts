import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { randomUUID } from "node:crypto";
import { ENV, loadEnv, type Env } from "./config/env.js";
import { AllExceptionsFilter } from "./common/exception.filter.js";
import { EnvelopeInterceptor } from "./common/http.js";
import { LOG_REDACT_PATHS, serializeError } from "./common/redact.js";
import { IpThrottlerGuard, throttlers, UserThrottlerGuard } from "./common/throttle.js";
import { SharedThrottlerStorage } from "./infra/rate-limit.storage.js";
import { InfraModule } from "./infra/infra.module.js";
import { CoreModule } from "./modules/core.module.js";
import { MailModule } from "./modules/mail/mail.service.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CsrfGuard, RolesGuard, SessionGuard } from "./modules/auth/guards.js";
import { UsersModule } from "./modules/users/users.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { ChainsModule } from "./modules/chains/chains.module.js";
import { MarketModule } from "./modules/market/market.module.js";
import { WalletsModule } from "./modules/wallets/wallets.module.js";
import { TransactionsModule } from "./modules/transactions/transactions.module.js";
import { PaymentsModule } from "./modules/payments/payments.module.js";
import { PortfolioModule } from "./modules/portfolio/portfolio.module.js";
import { CopilotModule } from "./modules/copilot/copilot.module.js";
import { SecurityModule } from "./modules/security/security.module.js";
import { NotificationsModule } from "./modules/notifications/notifications.module.js";
import { SwapsModule } from "./modules/swaps/swaps.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { IndexerModule } from "./modules/indexer/indexer.module.js";
import { ObservabilityModule } from "./modules/observability/observability.module.js";
import { RetentionModule } from "./modules/retention/retention.service.js";

const env = loadEnv();
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        // Every line says which deployment and release wrote it.
        base: { service: "payzen-api", env: env.APP_ENV, ...(env.RELEASE ? { release: env.RELEASE } : {}) },
        // 5xx at error level so log-based alerting can key on it; 4xx stay info (expected client errors).
        customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : "info"),
        redact: { paths: LOG_REDACT_PATHS, censor: "[REDACTED]" },
        genReqId: (req, res) => {
          const incoming = req.headers["x-request-id"];
          const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : randomUUID();
          res.setHeader("X-Request-Id", id);
          return id;
        },
        // Never log request bodies: they can contain passwords, codes and signed payloads.
        serializers: {
          // Error messages from RPC clients contain provider URLs (and their API keys).
          err: serializeError,
          req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url.split("?")[0] }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
        autoLogging: { ignore: (req) => (req.url ?? "").startsWith("/api/v1/health") },
        transport: env.LOG_FORMAT === "pretty" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
      },
    }),
    // Counters live in Redis when REDIS_URL is set (shared by every instance), else in memory.
    ThrottlerModule.forRootAsync({
      inject: [SharedThrottlerStorage, ENV],
      useFactory: (storage: SharedThrottlerStorage, config: Env) => ({ throttlers: throttlers(config), storage }),
    }),
    ScheduleModule.forRoot(),
    InfraModule,
    CoreModule,
    MailModule,
    ChainsModule,
    MarketModule,
    HealthModule,
    AuthModule,
    UsersModule,
    WalletsModule,
    TransactionsModule,
    PaymentsModule,
    PortfolioModule,
    CopilotModule,
    SecurityModule,
    NotificationsModule,
    SwapsModule,
    IndexerModule,
    AdminModule,
    ObservabilityModule,
    RetentionModule,
  ],
  providers: [
    // Order matters: per-IP throttle → authenticate → per-user throttle → CSRF → roles.
    { provide: APP_GUARD, useClass: IpThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
