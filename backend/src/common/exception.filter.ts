import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { ErrorReportingService } from "../infra/error-reporting.service.js";
import { MetricsService } from "../infra/metrics.service.js";
import { ThrottlerException } from "@nestjs/throttler";
import type { Response } from "express";
import { AppError, ErrorCode } from "./errors.js";
import type { AppRequest } from "./http.js";

/** Error codes counted in payzen_security_rejections_total (a fixed set, so the label stays bounded). */
export const SECURITY_REJECTION_CODES: ReadonlySet<string> = new Set([
  ErrorCode.UNAUTHENTICATED,
  ErrorCode.SESSION_EXPIRED,
  ErrorCode.FORBIDDEN,
  ErrorCode.CSRF_FAILED,
  ErrorCode.RATE_LIMITED,
  ErrorCode.INVALID_CREDENTIALS,
  ErrorCode.ACCOUNT_LOCKED,
  ErrorCode.ACCOUNT_SUSPENDED,
  ErrorCode.INVALID_CODE,
  ErrorCode.MFA_LOCKED,
  ErrorCode.REAUTHENTICATION_REQUIRED,
  ErrorCode.SIGNED_TX_MISMATCH,
]);

/** Messages pg / pg-pool use when no connection could be obtained (stable across pg 8.x). */
const PG_CONNECT_FAILURE = /^(timeout exceeded when trying to connect|Connection terminated due to connection timeout)/;

/**
 * Standard error envelope:
 *   { "error": { "code": "VALIDATION_FAILED", "message": "...", "details": [...], "requestId": "..." } }
 * Internal errors never leak stack traces or driver messages to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger("Errors");

  constructor(
    private readonly metrics: MetricsService,
    private readonly reporter: ErrorReportingService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<AppRequest>();
    const { status, code, message, details } = this.map(exception);
    if (SECURITY_REJECTION_CODES.has(code)) this.metrics.securityRejections.inc({ code });
    if (exception instanceof AppError && exception.retryAfter !== undefined) res.setHeader("Retry-After", String(exception.retryAfter));
    if (code === ErrorCode.SERVER_BUSY) {
      // Expected under overload, one per rejected request: count it, log it briefly, no stack.
      this.metrics.serverErrors.inc({ code });
      this.log.warn({ requestId: req.id, code }, "Rejected: server busy");
    } else if (status >= 500) {
      this.log.error({ err: exception, requestId: req.id }, "Unhandled error");
      this.metrics.serverErrors.inc({ code });
      // 503s are dependency outages (database, RPC): metrics and alerts cover them, and one
      // outage would otherwise produce an event per request. Everything else is a bug.
      if (status !== 503) {
        const route = (req as { route?: { path?: string } }).route?.path;
        this.reporter.capture(exception, { tags: { code, method: req.method, route: route ?? "unmatched" }, extra: { requestId: req.id } });
      }
    }
    res.status(status).json({ error: { code, message, ...(details !== undefined ? { details } : {}), requestId: req.id ?? null } });
  }

  private map(e: unknown): { status: number; code: string; message: string; details?: unknown } {
    if (e instanceof AppError) return { status: e.status, code: e.code, message: e.message, details: e.details };
    if (e instanceof ThrottlerException)
      return { status: 429, code: ErrorCode.RATE_LIMITED, message: "Too many requests. Please wait and try again." };
    const prismaCode = (e as { code?: unknown })?.code;
    if (typeof prismaCode === "string" && /^P\d{4}$/.test(prismaCode)) {
      if (prismaCode === "P2002") return { status: 409, code: ErrorCode.CONFLICT, message: "This record already exists" };
      if (prismaCode === "P2025") return { status: 404, code: ErrorCode.NOT_FOUND, message: "Resource not found" };
      if (prismaCode === "P1001" || prismaCode === "P1002" || prismaCode === "P2024")
        return { status: 503, code: "DATABASE_UNAVAILABLE", message: "The service is temporarily unavailable" };
    }
    // The pg pool's own failures to get a connection reach us unwrapped (no Prisma code). They are
    // a database outage or an exhausted pool, not a bug in the request: 503, like P1001.
    const message = (e as { message?: unknown })?.message;
    if (typeof message === "string" && PG_CONNECT_FAILURE.test(message))
      return { status: 503, code: "DATABASE_UNAVAILABLE", message: "The service is temporarily unavailable" };
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const code =
        status === 404 ? ErrorCode.NOT_FOUND
        : status === 401 ? ErrorCode.UNAUTHENTICATED
        : status === 403 ? ErrorCode.FORBIDDEN
        : status === 413 ? "PAYLOAD_TOO_LARGE"
        : status === 400 ? "BAD_REQUEST"
        : status >= 500 ? ErrorCode.INTERNAL
        : "HTTP_ERROR";
      return { status, code, message: status >= 500 ? "Something went wrong" : e.message };
    }
    // body-parser errors (malformed JSON, payload too large) carry a numeric status and a string
    // type. Upstream client libraries also set `status`, so the status alone says nothing.
    const { status: s, type } = (e ?? {}) as { status?: unknown; type?: unknown };
    if (typeof type === "string" && typeof s === "number" && s >= 400 && s < 500) {
      const tooLarge = type === "entity.too.large";
      return { status: s, code: tooLarge ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST", message: tooLarge ? "Request body is too large" : "Malformed request body" };
    }
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, code: ErrorCode.INTERNAL, message: "Something went wrong" };
  }
}
