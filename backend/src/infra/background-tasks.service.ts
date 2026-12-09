import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { scrubText } from "../common/redact.js";

/**
 * Work that must not hold up a response, such as sending the password-reset email. The response
 * then takes the same time whether or not the email address is registered (P7-03).
 *
 * Tasks are tracked, so shutdown waits for them (bounded) and tests can wait with `idle()`.
 * A failing task is logged by label, never rethrown: the caller has already answered.
 */
@Injectable()
export class BackgroundTasks implements OnApplicationShutdown {
  private readonly log = new Logger("BackgroundTasks");
  private readonly pending = new Set<Promise<void>>();
  /** Last task per key: tasks with the same key run one after another (e.g. per account). */
  private readonly tails = new Map<string, Promise<void>>();

  run(label: string, task: () => Promise<unknown>, key?: string): void {
    const before = (key && this.tails.get(key)) || Promise.resolve();
    const p: Promise<void> = before
      .then(task)
      .then(
        () => undefined,
        (err: unknown) => this.log.error(`${label} failed: ${scrubText(err instanceof Error ? err.message : String(err))}`),
      )
      .finally(() => {
        this.pending.delete(p);
        if (key && this.tails.get(key) === p) this.tails.delete(key);
      });
    this.pending.add(p);
    if (key) this.tails.set(key, p);
  }

  /** Resolves once every task started so far (and any they start) has finished. */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  async onApplicationShutdown() {
    await Promise.race([this.idle(), new Promise((r) => setTimeout(r, 10_000).unref())]);
  }
}
