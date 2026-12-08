/**
 * Runs at most `limit` tasks at once; the rest wait in arrival order. A caller that has waited
 * `maxWaitMs` without starting gets `GateTimeoutError` instead of an ever-growing queue, so an
 * overload fails fast and visibly rather than every caller timing out together.
 */
export class GateTimeoutError extends Error {
  constructor() {
    super("Timed out waiting for a free slot");
    this.name = "GateTimeoutError";
  }
}

export class ConcurrencyGate {
  private active = 0;
  private readonly waiting: { start: () => void; timer: NodeJS.Timeout }[] = [];

  constructor(
    readonly limit: number,
    readonly maxWaitMs: number,
  ) {
    if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
  }

  get running() {
    return this.active;
  }

  get queued() {
    return this.waiting.length;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const entry = {
        start: () => {
          clearTimeout(entry.timer);
          this.active++;
          resolve();
        },
        timer: setTimeout(() => {
          const i = this.waiting.indexOf(entry);
          if (i > -1) this.waiting.splice(i, 1);
          reject(new GateTimeoutError());
        }, this.maxWaitMs),
      };
      this.waiting.push(entry);
    });
  }

  private release() {
    this.active--;
    this.waiting.shift()?.start();
  }
}
