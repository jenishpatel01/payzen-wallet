import { type CanActivate, type ExecutionContext, HttpStatus, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ENV, type Env } from "../../config/env.js";
import { safeEqual } from "../../common/crypto.js";
import { AppError, ErrorCode, forbidden, unauthenticated } from "../../common/errors.js";
import { IS_PUBLIC, ROLES, type AppRequest } from "../../common/http.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { UserRole } from "../../generated/prisma/enums.js";
import { SessionService } from "./session.service.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Global guard 1: authentication. Every route requires a valid session unless
 * marked @Public(). On public routes a present, valid session is still attached.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    try {
      const user = await this.sessions.authenticate(req);
      if (user) req.user = user;
    } catch (err) {
      if (!isPublic) throw err;
    }
    if (!isPublic && !req.user) throw unauthenticated();
    return true;
  }
}

/**
 * Global guard 2: CSRF + Origin.
 * - Unsafe methods on authenticated routes must echo the session-bound CSRF token in X-CSRF-Token.
 * - Unsafe methods must come from an allowed Origin when the browser sends one
 *   (blocks login CSRF on public endpoints). Requests without Origin are non-browser clients.
 * - JSON-only bodies (enforced in main.ts) force a CORS preflight for cross-site scripts.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowed: Set<string>;
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
    @Inject(ENV) env: Env,
  ) {
    this.allowed = new Set([...env.CORS_ORIGINS, new URL(env.APP_BASE_URL).origin]);
  }

  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (SAFE_METHODS.has(req.method)) return true;
    const origin = req.headers.origin;
    if (origin && !this.allowed.has(origin)) throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.CSRF_FAILED, "Request origin is not allowed");
    // Public routes (login, register, reset...) rely on the Origin check above;
    // authenticated routes additionally need the session-bound token.
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    // Bearer tokens (native app) are never sent ambiently by a browser, so they need no CSRF token.
    if (req.user && !isPublic && req.user.authMethod !== "bearer") {
      const header = req.headers["x-csrf-token"];
      const expected = this.sessions.csrfFor(req.user.sessionId);
      if (typeof header !== "string" || !safeEqual(header, expected))
        throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.CSRF_FAILED, "Missing or invalid CSRF token");
    }
    return true;
  }
}

/**
 * Global guard 3: role-based authorization via @Roles(...). Staff routes also need two-step
 * verification on the account, so a stolen password alone can't reach admin tools (P7-06).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest<AppRequest>().user;
    if (!user || !roles.includes(user.role)) throw forbidden();
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId: user.id }, select: { enabledAt: true } });
    if (!mfa?.enabledAt)
      throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.ADMIN_MFA_REQUIRED, "Admin tools need two-step verification. Turn it on in Security settings, then try again.");
    return true;
  }
}

/**
 * Route guard for sensitive actions: the session must have signed in or reauthenticated
 * (POST /auth/reauthenticate) within REAUTH_WINDOW_MINUTES. Use with @UseGuards(RecentAuthGuard).
 */
@Injectable()
export class RecentAuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (!req.user) throw unauthenticated();
    if (!(await this.sessions.isRecentlyAuthenticated(req.user.sessionId)))
      throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.REAUTHENTICATION_REQUIRED, "Confirm it's you to continue: enter your password again.");
    return true;
  }
}
