import { Injectable } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";
import { sha256 } from "../common/crypto.js";
import { conflict, ErrorCode, unprocessable } from "../common/errors.js";
import { jsonSafe } from "../common/http.js";
import type { Prisma } from "../generated/prisma/client.js";

const TTL_MS = 24 * 60 * 60 * 1000;

/** Deterministic JSON (sorted keys) so the same body always hashes the same. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(jsonSafe(value));
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/**
 * Idempotency for unsafe operations (transaction submit, payment requests…).
 *
 * The first request with a key inserts an IN_PROGRESS row (the unique index on
 * (user, route, key) guarantees exactly one winner), runs the operation, then
 * stores the response. Replays with the same body get the stored response;
 * a different body with the same key is rejected; a concurrent duplicate gets 409.
 * If the operation throws, the key is released so the client can retry.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(userId: string, route: string, key: string | undefined, body: unknown, op: () => Promise<T>): Promise<T> {
    if (!key) return op();
    const requestHash = sha256(canonical(body));

    const existing = await this.prisma.idempotencyKey.findUnique({ where: { userId_route_key: { userId, route, key } } });
    if (existing && existing.expiresAt > new Date()) return this.replay<T>(existing, requestHash);
    if (existing) await this.prisma.idempotencyKey.delete({ where: { id: existing.id } });

    let rowId: string;
    try {
      const row = await this.prisma.idempotencyKey.create({
        data: { userId, route, key, requestHash, state: "IN_PROGRESS", expiresAt: new Date(Date.now() + TTL_MS) },
      });
      rowId = row.id;
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") {
        const winner = await this.prisma.idempotencyKey.findUnique({ where: { userId_route_key: { userId, route, key } } });
        if (winner) return this.replay<T>(winner, requestHash);
      }
      throw err;
    }

    try {
      const result = await op();
      await this.prisma.idempotencyKey.update({
        where: { id: rowId },
        data: { state: "COMPLETED", responseCode: 200, responseBody: jsonSafe(result) as Prisma.InputJsonValue },
      });
      return result;
    } catch (err) {
      await this.prisma.idempotencyKey.delete({ where: { id: rowId } }).catch(() => undefined);
      throw err;
    }
  }

  private replay<T>(row: { requestHash: string; state: string; responseBody: unknown }, requestHash: string): T {
    if (row.requestHash !== requestHash)
      throw unprocessable(ErrorCode.IDEMPOTENCY_KEY_REUSED, "This Idempotency-Key was already used with a different request");
    if (row.state !== "COMPLETED")
      throw conflict(ErrorCode.IDEMPOTENCY_IN_PROGRESS, "A request with this Idempotency-Key is still being processed");
    return row.responseBody as T;
  }
}
