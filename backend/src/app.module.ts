import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { ENV, loadEnv, type Env } from "./config/env.js";
import { AllExceptionsFilter } from "./common/exception.filter.js";
import { EnvelopeInterceptor } from "./common/http.js";
import { loggerOptions } from "./common/logging.js";
import { IpThrottlerGuard, throttlers, UserThrottlerGuard } from "./common/throttle.js";
import { SharedThrottlerStorage } from "./infra/rate-limit.storage.js";
import { InfraModule } from "./infra/infra.module.js";
import { CoreModule } from "./modules/core.module.js";
import { MailModule } from "./modules/mail/mail.service.js";
import { SmsModule } from "./modules/sms/sms.service.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CsrfGuard, RolesGuard, SessionGuard } from "./modules/auth/guards.js";
import { UsersModule } from "./modules/users/users.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { ChainsModule } from "./modules/chains/chains.module.js";
import { MarketModule } from "./modules/market/market.module.js";
import { FxModule } from "./modules/market/fx.module.js";
import { WalletsModule } from "./modules/wallets/wallets.module.js";
import { TransactionsModule } from "./modules/transactions/transactions.module.js";
import { PaymentsModule } from "./modules/payments/payments.module.js";
import { ManualPortfolioModule } from "./modules/portfolio/manual-portfolio.module.js";
import { PortfolioModule } from "./modules/portfolio/portfolio.module.js";
import { AssistantModule } from "./modules/assistant/assistant.module.js";
import { CopilotModule } from "./modules/copilot/copilot.module.js";
import { SecurityModule } from "./modules/security/security.module.js";
import { NotificationsModule } from "./modules/notifications/notifications.module.js";
import { SwapsModule } from "./modules/swaps/swaps.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { IndexerModule } from "./modules/indexer/indexer.module.js";
import { ObservabilityModule } from "./modules/observability/observability.module.js";
import { RetentionModule } from "./modules/retention/retention.service.js";

const env = loadEnv();

@Module({
  imports: [
    LoggerModule.forRoot({ pinoHttp: loggerOptions(env) }),
    // Counters live in Redis when REDIS_URL is set (shared by every instance), else in memory.
    ThrottlerModule.forRootAsync({
      inject: [SharedThrottlerStorage, ENV],
      useFactory: (storage: SharedThrottlerStorage, config: Env) => ({ throttlers: throttlers(config), storage }),
    }),
    ScheduleModule.forRoot(),
    InfraModule,
    CoreModule,
    MailModule,
    SmsModule,
    ChainsModule,
    MarketModule,
    FxModule,
    HealthModule,
    AuthModule,
    UsersModule,
    WalletsModule,
    TransactionsModule,
    PaymentsModule,
    PortfolioModule,
    AssistantModule,
    ManualPortfolioModule,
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
