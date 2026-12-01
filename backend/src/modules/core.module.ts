import { Global, Module } from "@nestjs/common";
import { ChallengeService } from "./auth/challenge.service.js";
import { PasswordService } from "./auth/password.service.js";
import { SessionService } from "./auth/session.service.js";
import { NotificationsService } from "./notifications/notifications.service.js";
import { SecurityEventsService } from "./security/security-events.service.js";

/**
 * Cross-cutting domain services used by many feature modules
 * (sessions, passwords, one-time codes, notifications, security events).
 * Kept global so feature modules don't import each other just for these.
 */
@Global()
@Module({
  providers: [SessionService, PasswordService, ChallengeService, NotificationsService, SecurityEventsService],
  exports: [SessionService, PasswordService, ChallengeService, NotificationsService, SecurityEventsService],
})
export class CoreModule {}
