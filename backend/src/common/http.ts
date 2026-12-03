import {
  createParamDecorator,
  SetMetadata,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request } from "express";
import { map, type Observable } from "rxjs";
import { Page } from "./pagination.js";
import { ipPrefix } from "./redact.js";
import type { UserRole } from "../generated/prisma/enums.js";

/** Authenticated principal attached to the request by the SessionGuard. */
export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  sessionId: string;
  deviceId: string | null;
  /** How the request proved the session: browser cookie, or bearer token from the native app. */
  authMethod?: "cookie" | "bearer";
}

export type AppRequest = Request & { user?: AuthUser; id?: string | number };

export const IS_PUBLIC = "payzen:public";
/** Route is reachable without a session. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = "payzen:roles";
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AppRequest>();
  if (!req.user) throw new Error("CurrentUser used on a public route");
  return req.user;
});

export interface ClientInfo {
  ip: string | null;
  ipPrefix: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export const Client = createParamDecorator((_: unknown, ctx: ExecutionContext): ClientInfo => clientInfo(ctx.switchToHttp().getRequest()));

export function clientInfo(req: AppRequest): ClientInfo {
  const ip = req.ip ?? null;
  const ua = req.headers["user-agent"];
  return {
    ip,
    ipPrefix: ipPrefix(ip),
    userAgent: typeof ua === "string" ? ua.slice(0, 400) : null,
    requestId: req.id != null ? String(req.id) : null,
  };
}

/** Header value, or undefined. */
export const IdempotencyHeader = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => {
  const v = ctx.switchToHttp().getRequest<AppRequest>().headers["idempotency-key"];
  return typeof v === "string" ? v : undefined;
});

/** Converts bigint / Decimal / Date into JSON-safe values. */
export function jsonSafe(value: unknown, depth = 0): unknown {
  if (depth > 20) return value;
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => jsonSafe(v, depth + 1));
  const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
  if (ctor === "Decimal" || ctor === "Decimal2") return (value as { toFixed(): string }).toFixed();
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = jsonSafe(v, depth + 1);
  return out;
}

/** Success envelope: { data } or { data, meta: { nextCursor } } for pages. */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((result) => {
        if (result instanceof Page) return { data: jsonSafe(result.items), meta: { nextCursor: result.nextCursor } };
        return { data: jsonSafe(result ?? null) };
      }),
    );
  }
}
