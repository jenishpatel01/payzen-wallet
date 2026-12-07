import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";
import { ErrorReportingService } from "./error-reporting.service.js";
import { MetricsService } from "./metrics.service.js";

export interface JobStatus {
  name: string;
  running: boolean;
  runs: number;
  failures: number;
  consecutiveFailures: number;
  lastStartedAt: Date | null;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastDurationMs: number | null;
  /** Error class and code only: messages can carry RPC hosts or SQL. */
  lastError: string | null;
}

/**
 * Runs every in-process background job (tx monitor, indexer, payment expiry, snapshots,
 * bridge polling) and records how each run went.
 *
 * - A run never throws: failures are logged with the job name and counted. Without this,
 *   a job rejecting inside `setInterval(() => void job())` (e.g. a database blip) is an
 *   unhandled rejection, which terminates the Node process.
 * - Overlapping runs of the same job are skipped, not queued.
 * - On shutdown, new runs are refused and in-flight runs get a bounded time to finish
 *   before the database pool closes.
 *
 * Status is per process (exposed to admins and as Prometheus metrics). Durable job state
 * (indexer cursors, transaction claims) stays in Postgres, as before.
 */
@Injectable()
export class JobsService implements BeforeApplicationShutdown {
  private readonly log = new Logger("Jobs");
  private readonly jobs = new Map<string, JobStatus>();
  private readonly inFlight = new Set<Promise<void>>();
  private stopping = false;

  constructor(
    private readonly metrics: MetricsService,
    @Inject(ENV) private readonly env: Env,
    private readonly reporter: ErrorReportingService,
  ) {}

  private status(name: string): JobStatus {
    let s = this.jobs.get(name);
    if (!s) {
      s = { name, running: false, runs: 0, failures: 0, consecutiveFailures: 0, lastStartedAt: null, lastSuccessAt: null, lastFailureAt: null, lastDurationMs: null, lastError: null };
      this.jobs.set(name, s);
    }
    return s;
  }

  /** Registers a job name so it is reported before its first run. */
  register(name: string) {
    this.status(name);
  }

  async run(name: string, fn: () => Promise<unknown>): Promise<void> {
    const s = this.status(name);
    if (this.stopping) return;
    if (s.running) {
      this.metrics.jobRuns.inc({ job: name, outcome: "skipped_overlap" });
      return;
    }
    s.running = true;
    s.lastStartedAt = new Date();
    const started = performance.now();
    const p = (async () => {
      try {
        await fn();
        s.consecutiveFailures = 0;
        s.lastSuccessAt = new Date();
        this.metrics.jobRuns.inc({ job: name, outcome: "success" });
        this.metrics.jobLastSuccess.set({ job: name }, Math.floor(s.lastSuccessAt.getTime() / 1000));
      } catch (err) {
        s.failures++;
        s.consecutiveFailures++;
        s.lastFailureAt = new Date();
        s.lastError = errorLabel(err);
        this.metrics.jobRuns.inc({ job: name, outcome: "failure" });
        // Escalate when a job keeps failing: one bad tick is noise, a streak is an incident.
        const level = s.consecutiveFailures >= 5 ? "error" : "warn";
        this.log[level]({ err, job: name, consecutiveFailures: s.consecutiveFailures }, `Job ${name} failed`);
        // Report the start of a failure streak and its escalation, not every tick.
        if (s.consecutiveFailures === 1 || s.consecutiveFailures === 5)
          this.reporter.capture(err, { tags: { job: name }, extra: { consecutiveFailures: s.consecutiveFailures }, level: level === "error" ? "error" : "warning" });
      } finally {
        s.runs++;
        s.running = false;
        s.lastDurationMs = Math.round(performance.now() - started);
        this.metrics.jobDuration.observe({ job: name }, s.lastDurationMs / 1000);
        this.metrics.jobConsecutiveFailures.set({ job: name }, s.consecutiveFailures);
      }
    })();
    this.inFlight.add(p);
    try {
      await p;
    } finally {
      this.inFlight.delete(p);
    }
  }

  snapshot(): JobStatus[] {
    return [...this.jobs.values()].map((s) => ({ ...s })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Runs before the HTTP server and the database pool close (see Nest's shutdown order). */
  async beforeApplicationShutdown() {
    this.stopping = true;
    if (!this.inFlight.size) return;
    const limit = Math.max(1_000, this.env.SHUTDOWN_TIMEOUT_MS - this.env.SHUTDOWN_DRAIN_MS - 5_000);
    this.log.log(`Waiting up to ${limit} ms for ${this.inFlight.size} running job(s)`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([Promise.allSettled([...this.inFlight]), new Promise((r) => (timer = setTimeout(r, limit)))]);
    clearTimeout(timer);
  }
}

function errorLabel(err: unknown): string {
  const e = err as { name?: string; code?: string | number };
  return [e?.name ?? "Error", e?.code].filter((x) => x !== undefined).join(" ");
}
