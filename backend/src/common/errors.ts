import { HttpStatus } from "@nestjs/common";

/** Stable, documented error codes. Clients switch on `code`, never on `message`. */
export const ErrorCode = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  FORBIDDEN: "FORBIDDEN",
  CSRF_FAILED: "CSRF_FAILED",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  AI_UNAVAILABLE: "AI_UNAVAILABLE",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  ACCOUNT_LOCKED: "ACCOUNT_LOCKED",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  INVALID_CODE: "INVALID_CODE",
  /** The account uses two-step verification and the request didn't include a valid second factor */
  MFA_REQUIRED: "MFA_REQUIRED",
  /** Staff routes need two-step verification turned on for the account */
  ADMIN_MFA_REQUIRED: "ADMIN_MFA_REQUIRED",
  /** Too many wrong second-factor codes; try again later */
  MFA_LOCKED: "MFA_LOCKED",
  /** Two-step verification isn't configured on this server (MFA_ENCRYPTION_KEY unset) */
  MFA_UNAVAILABLE: "MFA_UNAVAILABLE",
  /** Sensitive action: confirm your password (and second factor) first via POST /auth/reauthenticate */
  REAUTHENTICATION_REQUIRED: "REAUTHENTICATION_REQUIRED",
  WEAK_PASSWORD: "WEAK_PASSWORD",
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  IDEMPOTENCY_IN_PROGRESS: "IDEMPOTENCY_IN_PROGRESS",
  UNSUPPORTED_NETWORK: "UNSUPPORTED_NETWORK",
  MAINNET_DISABLED: "MAINNET_DISABLED",
  INVALID_ADDRESS: "INVALID_ADDRESS",
  UNSUPPORTED_ASSET: "UNSUPPORTED_ASSET",
  INVALID_AMOUNT: "INVALID_AMOUNT",
  INSUFFICIENT_BALANCE: "INSUFFICIENT_BALANCE",
  INSUFFICIENT_FEE_BALANCE: "INSUFFICIENT_FEE_BALANCE",
  INTENT_EXPIRED: "INTENT_EXPIRED",
  INTENT_CONSUMED: "INTENT_CONSUMED",
  SIGNED_TX_INVALID: "SIGNED_TX_INVALID",
  SIGNED_TX_MISMATCH: "SIGNED_TX_MISMATCH",
  BROADCAST_REJECTED: "BROADCAST_REJECTED",
  QUOTE_EXPIRED: "QUOTE_EXPIRED",
  PROVIDER_NOT_CONFIGURED: "PROVIDER_NOT_CONFIGURED",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE",
  /** Outgoing transactions are switched off on this server (TRANSACTIONS_PAUSED); retry later */
  TRANSACTIONS_PAUSED: "TRANSACTIONS_PAUSED",
  /** The swap quote names a router or approval spender that isn't on the pinned list */
  SWAP_ROUTE_REFUSED: "SWAP_ROUTE_REFUSED",
  RPC_UNAVAILABLE: "RPC_UNAVAILABLE",
  /** Too much work of one kind queued (e.g. password checks during a sign-in burst); retry after `Retry-After` seconds */
  SERVER_BUSY: "SERVER_BUSY",
  PAYMENT_REQUEST_CLOSED: "PAYMENT_REQUEST_CLOSED",
  /** No SMS provider is configured (SMS_PROVIDER=none), so phone numbers can't be verified */
  SMS_UNAVAILABLE: "SMS_UNAVAILABLE",
  INTERNAL: "INTERNAL",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppError extends Error {
  constructor(
    readonly status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
    /** Seconds; sent as the Retry-After header */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (code: ErrorCode, message: string, details?: unknown) =>
  new AppError(HttpStatus.BAD_REQUEST, code, message, details);
export const unprocessable = (code: ErrorCode, message: string, details?: unknown) =>
  new AppError(HttpStatus.UNPROCESSABLE_ENTITY, code, message, details);
export const notFound = (what = "Resource") => new AppError(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${what} not found`);
export const forbidden = (message = "You do not have access to this resource") =>
  new AppError(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message);
export const unauthenticated = (code: ErrorCode = ErrorCode.UNAUTHENTICATED, message = "Sign in to continue") =>
  new AppError(HttpStatus.UNAUTHORIZED, code, message);
export const conflict = (code: ErrorCode, message: string, details?: unknown) =>
  new AppError(HttpStatus.CONFLICT, code, message, details);
export const unavailable = (code: ErrorCode, message: string) => new AppError(HttpStatus.SERVICE_UNAVAILABLE, code, message);
export const busy = (message: string, retryAfter: number) =>
  new AppError(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVER_BUSY, message, undefined, retryAfter);
