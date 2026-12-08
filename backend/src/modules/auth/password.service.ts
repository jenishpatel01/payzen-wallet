import { Inject, Injectable, Optional } from "@nestjs/common";
import argon2 from "argon2";
import { Gauge } from "prom-client";
import { ConcurrencyGate, GateTimeoutError } from "../../common/concurrency-gate.js";
import { busy, ErrorCode, unprocessable } from "../../common/errors.js";
import { ENV, type Env } from "../../config/env.js";
import { MetricsService } from "../../infra/metrics.service.js";

/**
 * Argon2id, 64 MiB / t=3 / p=1 (above the OWASP minimum).
 * Parameters live in the PHC string, so they can be raised later; old hashes
 * are upgraded on the next successful login (needsRehash).
 */
const OPTIONS = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** Verified against when the account doesn't exist, so timing doesn't reveal registration. */
  private readonly dummyHash: Promise<string> = argon2.hash("payzen-timing-equaliser", OPTIONS);

  /**
   * Hashing is CPU- and memory-bound and runs on libuv's small thread pool, which DNS lookups and
   * file I/O share. Unbounded, a burst of sign-ins queued every hash at once: memory climbed by
   * 64 MiB per running hash and every sign-in waited behind all the others until clients timed
   * out (docs/release/performance-baselines.md). The gate caps both; a caller still waiting at the
   * limit (PASSWORD_HASH_MAX_WAIT_MS) gets SERVER_BUSY with Retry-After.
   */
  private readonly gate: ConcurrencyGate;

  constructor(@Optional() @Inject(ENV) env?: Env, @Optional() metrics?: MetricsService) {
    this.gate = new ConcurrencyGate(env?.PASSWORD_HASH_CONCURRENCY ?? 2, env?.PASSWORD_HASH_MAX_WAIT_MS ?? 5_000);
    if (metrics) {
      const gate = this.gate;
      new Gauge({
        name: "payzen_password_hash_slots",
        help: "Password hashes running and waiting for a slot on this instance",
        labelNames: ["state"] as const,
        registers: [metrics.registry],
        collect() {
          this.set({ state: "running" }, gate.running);
          this.set({ state: "waiting" }, gate.queued);
        },
      });
    }
  }

  /** Runs one hash or verification through the gate; a timeout becomes SERVER_BUSY (never a wrong answer). */
  private async gated<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await this.gate.run(task);
    } catch (err) {
      if (err instanceof GateTimeoutError) throw busy("PAYZEN is busy right now. Please try again in a few seconds.", Math.max(1, Math.ceil(this.gate.maxWaitMs / 1000)));
      throw err;
    }
  }

  hash(password: string) {
    return this.gated(() => argon2.hash(password, OPTIONS));
  }

  /**
   * True only for a matching password. Throws SERVER_BUSY when the check couldn't run; callers let
   * it propagate, so an overloaded server never counts as a wrong password or a failed attempt.
   */
  async verify(hash: string | null, password: string): Promise<boolean> {
    const target = hash ?? (await this.dummyHash);
    return this.gated(async () => {
      try {
        return await argon2.verify(target, password);
      } catch {
        return false;
      }
    });
  }

  needsRehash(hash: string) {
    return argon2.needsRehash(hash, OPTIONS);
  }

  /** Same rule the signup screen enforces: 10–128 chars, upper, lower, digit, symbol. */
  assertStrong(password: string, context: { email?: string } = {}) {
    const problems: string[] = [];
    if (password.length < 10) problems.push("at least 10 characters");
    if (password.length > 128) problems.push("at most 128 characters");
    if (!/[a-z]/.test(password)) problems.push("a lower-case letter");
    if (!/[A-Z]/.test(password)) problems.push("an upper-case letter");
    if (!/\d/.test(password)) problems.push("a number");
    if (!/[^A-Za-z0-9]/.test(password)) problems.push("a symbol");
    const local = context.email?.split("@")[0]?.toLowerCase();
    if (local && local.length >= 4 && password.toLowerCase().includes(local)) problems.push("no part of your email address");
    if (problems.length)
      throw unprocessable(ErrorCode.WEAK_PASSWORD, `Password needs ${problems.join(", ")}`, { requirements: problems });
  }
}
