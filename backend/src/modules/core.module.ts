import { Global, Module } from "@nestjs/common";
import { ChallengeService } from "./auth/challenge.service.js";
import { RecentAuthGuard } from "./auth/guards.js";
import { MfaService } from "./auth/mfa.service.js";
import { PasswordService } from "./auth/password.service.js";
import { SessionService } from "./auth/session.service.js";
import { NotificationsService } from "./notifications/notifications.service.js";
import { PUSH_TRANSPORT, PushService } from "./notifications/push.service.js";
import { SecurityEventsService } from "./security/security-events.service.js";

/**
 * Cross-cutting domain services used by many feature modules
 * (sessions, passwords, one-time codes, second factors, notifications, security events).
 * Kept global so feature modules don't import each other just for these.
 */
@Global()
@Module({
  // PUSH_TRANSPORT null = Expo's HTTP API (tests replace it with an in-memory transport).
  providers: [SessionService, PasswordService, ChallengeService, MfaService, RecentAuthGuard, NotificationsService, PushService, SecurityEventsService, { provide: PUSH_TRANSPORT, useValue: null }],
  exports: [SessionService, PasswordService, ChallengeService, MfaService, RecentAuthGuard, NotificationsService, PushService, SecurityEventsService],
})
export class CoreModule {}
