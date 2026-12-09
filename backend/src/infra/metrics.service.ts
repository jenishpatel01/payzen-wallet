import { Inject, Injectable } from "@nestjs/common";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import { ENV, type Env } from "../config/env.js";

/**
 * Prometheus metrics, exposed at GET /api/v1/metrics when METRICS_TOKEN is set.
 *
 * One registry per app instance (not prom-client's global one), so several Nest apps
 * in one process (the integration tests) don't collide. Labels are bounded: HTTP
 * metrics use the matched route pattern (`/api/v1/transactions/:id`), never the raw
 * URL, and nothing user-identifying is ever a label.
 */
@Injectable()
export class MetricsService {
  readonly enabled: boolean;
  readonly registry = new Registry();

  readonly httpDuration = new Histogram({
    name: "payzen_http_request_duration_seconds",
    help: "HTTP request duration by route pattern, method and status class",
    labelNames: ["method", "route", "status"] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
    registers: [this.registry],
  });

  readonly serverErrors = new Counter({
    name: "payzen_http_server_errors_total",
    help: "Responses with status >= 500 produced by the exception filter (unhandled or dependency errors)",
    labelNames: ["code"] as const,
    registers: [this.registry],
  });

  readonly jobRuns = new Counter({
    name: "payzen_job_runs_total",
    help: "Background job executions by outcome",
    labelNames: ["job", "outcome"] as const,
    registers: [this.registry],
  });

  readonly jobDuration = new Histogram({
    name: "payzen_job_duration_seconds",
    help: "Background job execution time",
    labelNames: ["job"] as const,
    buckets: [0.05, 0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
    registers: [this.registry],
  });

  readonly jobLastSuccess = new Gauge({
    name: "payzen_job_last_success_timestamp_seconds",
    help: "Unix time of the last successful run of each background job",
    labelNames: ["job"] as const,
    registers: [this.registry],
  });

  readonly jobConsecutiveFailures = new Gauge({
    name: "payzen_job_consecutive_failures",
    help: "Failed runs in a row per background job (0 after a success)",
    labelNames: ["job"] as const,
    registers: [this.registry],
  });

  readonly accountsErased = new Counter({
    name: "payzen_accounts_erased_total",
    help: "Deactivated accounts whose personal data was scrubbed after the grace period",
    registers: [this.registry],
  });

  readonly retentionDeleted = new Counter({
    name: "payzen_retention_deleted_rows_total",
    help: "Expired operational rows removed by the retention cleanup job, per table",
    labelNames: ["table"] as const,
    registers: [this.registry],
  });

  readonly redisUp = new Gauge({
    name: "payzen_redis_up",
    help: "1 while this instance is connected to Redis (shared rate limits); 0 when disconnected or not configured",
    registers: [this.registry],
  });

  readonly rateLimitFallbacks = new Counter({
    name: "payzen_rate_limit_fallback_total",
    help: "Rate-limit checks counted in local memory because Redis was configured but unavailable",
    registers: [this.registry],
  });

  /** Security events by type and severity. Both labels are fixed enums; no user, IP or device. */
  readonly securityEvents = new Counter({
    name: "payzen_security_events_total",
    help: "Security events recorded for users' security history, by type and severity",
    labelNames: ["type", "severity"] as const,
    registers: [this.registry],
  });

  readonly securityEventWriteFailures = new Counter({
    name: "payzen_security_event_write_failures_total",
    help: "Security events that could not be stored (the user's security history has a gap)",
    registers: [this.registry],
  });

  /** Requests refused for a security reason. Covers attempts that create no stored event (e.g. unknown email). */
  readonly securityRejections = new Counter({
    name: "payzen_security_rejections_total",
    help: "Requests refused for authentication, CSRF, rate-limit or verification reasons, by error code",
    labelNames: ["code"] as const,
    registers: [this.registry],
  });

  constructor(@Inject(ENV) env: Env) {
    this.enabled = !!env.METRICS_TOKEN;
    this.registry.setDefaultLabels({ env: env.APP_ENV });
    new Gauge({
      name: "payzen_build_info",
      help: "Always 1; labels identify the running release",
      labelNames: ["release", "node"] as const,
      registers: [this.registry],
    }).set({ release: env.RELEASE ?? "unknown", node: process.version }, 1);
    // Process metrics (CPU, memory, event-loop lag, GC) only when someone can read them.
    if (this.enabled) collectDefaultMetrics({ register: this.registry, prefix: "payzen_" });
  }

  /** Express middleware timing every request. Mounted first in configureApp when metrics are enabled. */
  httpMiddleware() {
    return (req: { method: string; baseUrl?: string; route?: { path?: string } }, res: { statusCode: number; once: (e: "finish", cb: () => void) => void }, next: () => void) => {
      const stop = this.httpDuration.startTimer();
      res.once("finish", () => {
        // req.route is set once Express matched a handler. Unmatched requests (404 probes, scanners)
        // end in Nest's wildcard not-found route; they share one label.
        const path = req.route?.path ? `${req.baseUrl ?? ""}${req.route.path}` : "";
        const route = path && !path.includes("*") ? path : "unmatched";
        stop({ method: req.method, route, status: `${Math.floor(res.statusCode / 100)}xx` });
      });
      next();
    };
  }
}
