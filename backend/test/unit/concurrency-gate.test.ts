import { describe, expect, it } from "vitest";
import { ConcurrencyGate, GateTimeoutError } from "../../src/common/concurrency-gate.js";
import { AppError, ErrorCode } from "../../src/common/errors.js";
import type { Env } from "../../src/config/env.js";
import { PasswordService } from "../../src/modules/auth/password.service.js";

/** A task that runs until `finish()` is called. */
function held() {
  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  return { finish, task: () => done };
}

describe("ConcurrencyGate", () => {
  it("runs at most `limit` tasks at once and starts waiters in arrival order", async () => {
    const gate = new ConcurrencyGate(2, 10_000);
    const a = held();
    const b = held();
    const started: string[] = [];
    const pa = gate.run(async () => (started.push("a"), a.task()));
    const pb = gate.run(async () => (started.push("b"), b.task()));
    const pc = gate.run(async () => (started.push("c"), "c"));
    const pd = gate.run(async () => (started.push("d"), "d"));
    await Promise.resolve();
    expect(started).toEqual(["a", "b"]);
    expect(gate.running).toBe(2);
    expect(gate.queued).toBe(2);

    b.finish();
    await pb;
    expect(await pc).toBe("c");
    a.finish();
    await pa;
    expect(await pd).toBe("d");
    expect(started).toEqual(["a", "b", "c", "d"]);
    expect(gate.running).toBe(0);
    expect(gate.queued).toBe(0);
  });

  it("refuses a waiter that can't start within maxWaitMs, without running it", async () => {
    const gate = new ConcurrencyGate(1, 100);
    const a = held();
    const pa = gate.run(a.task);
    let ran = false;
    await expect(gate.run(async () => (ran = true))).rejects.toBeInstanceOf(GateTimeoutError);
    expect(ran).toBe(false);
    expect(gate.queued).toBe(0);
    a.finish();
    await pa;
    // The slot is free again afterwards.
    expect(await gate.run(async () => "ok")).toBe("ok");
  });

  it("frees the slot when a task throws", async () => {
    const gate = new ConcurrencyGate(1, 1_000);
    await expect(gate.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(gate.running).toBe(0);
    expect(await gate.run(async () => 1)).toBe(1);
  });
});

describe("PasswordService under load", () => {
  it("answers SERVER_BUSY with Retry-After instead of a wrong-password result when no slot frees up", async () => {
    const p = new PasswordService({ PASSWORD_HASH_CONCURRENCY: 1, PASSWORD_HASH_MAX_WAIT_MS: 100 } as Env);
    const h = await p.hash("Valid-Password-9");
    const blocker = held();
    // Occupy the only slot the way a long-running hash would.
    const occupied = (p as unknown as { gate: ConcurrencyGate }).gate.run(blocker.task);

    const err = await p.verify(h, "Valid-Password-9").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(ErrorCode.SERVER_BUSY);
    expect((err as AppError).status).toBe(503);
    expect((err as AppError).retryAfter).toBe(1);
    await expect(p.hash("Another-Password-1")).rejects.toMatchObject({ code: ErrorCode.SERVER_BUSY });

    blocker.finish();
    await occupied;
    expect(await p.verify(h, "Valid-Password-9")).toBe(true);
  });
});
