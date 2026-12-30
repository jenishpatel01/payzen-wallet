import { z } from "zod";

/**
 * Environment configuration, validated once at startup. The process refuses to
 * boot with a missing or malformed value instead of failing later at runtime.
 *
 * RPC endpoints are declared per network as RPC_URLS_<NETWORK_ID> with the id
 * upper-cased and dashes turned into underscores, comma-separated for failover:
 *   RPC_URLS_ETHEREUM_SEPOLIA=https://a.example,https://b.example
 */
const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === "true" || v === "1"));

const csv = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []));

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /**
     * Deployment environment, for logs, metrics and safety checks. Staging and production both
     * run with NODE_ENV=production; APP_ENV tells them apart. Default: derived from NODE_ENV.
     */
    APP_ENV: z.enum(["development", "test", "staging", "production"]).optional(),
    /** Release identifier (e.g. the git commit SHA), reported in logs and metrics. */
    RELEASE: z.string().max(64).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    /** json (one object per line, for log platforms) | pretty (needs the pino-pretty dev dependency). Default: pretty in development. */
    LOG_FORMAT: z.enum(["json", "pretty"]).optional(),
    /** Public URL of the web app, used in emails and payment links */
    APP_BASE_URL: z.url().default("http://localhost:6969"),
    /** Exact origins allowed for CORS + Origin checks */
    CORS_ORIGINS: csv,
    /** Number of trusted reverse proxies in front of the API (Express "trust proxy") */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
    /** CLI only (prisma.config.ts): direct, non-pooled URL for migrations. Validated here so a typo fails early. */
    DIRECT_DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL").optional(),

    /**
     * Shared rate-limit counters (redis:// or rediss:// for TLS). Unset = each instance counts on
     * its own. Required for correct limits with more than one API instance.
     */
    REDIS_URL: z.string().regex(/^rediss?:\/\//, "must be a redis:// or rediss:// URL").optional(),
    /** Requests per minute per signed-in account, across all routes (per-IP limits apply as well). */
    RATE_LIMIT_USER_PER_MIN: z.coerce.number().int().min(1).max(100_000).default(600),
    /** Per-command budget; slower answers fall back to local counting for that request. */
    REDIS_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(20).max(5_000).default(250),

    /** Error tracking (Sentry protocol). Unset = off; nothing is sent anywhere. */
    SENTRY_DSN: z.url().regex(/^https:\/\//, "must be an https DSN").optional(),

    /** Bearer token for GET /api/v1/metrics (Prometheus). Unset = the endpoint does not exist. */
    METRICS_TOKEN: z.string().min(32, "must be at least 32 characters").optional(),

    /** On SIGTERM, readiness reports 503 for this long before the server stops accepting connections, so load balancers drain it. Default: 5000 in production, 0 otherwise. */
    SHUTDOWN_DRAIN_MS: z.coerce.number().int().min(0).max(60_000).optional(),
    /** Hard limit for a graceful shutdown; the process exits with code 1 after it. */
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(25_000),
    /** Max time to receive a full request (headers + body). Slow-client protection. */
    HTTP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(30_000),
    /** Idle keep-alive timeout. Must exceed the load balancer's idle timeout (often 60 s) to avoid 502s. */
    HTTP_KEEPALIVE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(65_000),
    /**
     * Password hashes (argon2id, 64 MiB each) computed at once per instance. More only helps with
     * more CPU cores; each slot holds 64 MiB while it runs. The rest wait in line.
     */
    PASSWORD_HASH_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    /** How long a sign-in may wait in that line before it is refused with 503 SERVER_BUSY and Retry-After. */
    PASSWORD_HASH_MAX_WAIT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),

    /** HMAC key for CSRF tokens and challenge hashing. 32+ random bytes. */
    SESSION_SECRET: z.string().min(43, "SESSION_SECRET must be at least 32 random bytes (base64url)"),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24 * 7),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(60 * 24 * 7).default(60 * 12),
    COOKIE_SECURE: bool(true),
    /** Require an emailed code when signing in from an unrecognised device */
    LOGIN_OTP_NEW_DEVICE: bool(true),
    /**
     * Encrypts authenticator-app (TOTP) secrets at rest and keys backup-code hashes. 32 random bytes,
     * base64url. Unset = two-factor enrollment is unavailable (accounts that already use it can't
     * sign in until it is restored, so never remove it once set).
     */
    MFA_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, "must be 32 random bytes, base64url (43 characters)")
      .optional(),
    /**
     * The key MFA_ENCRYPTION_KEY replaced, during a rotation: secrets it encrypted are still read
     * (and re-encrypted under the new key when used, or by `npm run mfa:rotate-key`), and backup
     * codes hashed under it still work. Remove it once no backup code depends on it.
     */
    MFA_ENCRYPTION_KEY_PREVIOUS: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, "must be 32 random bytes, base64url (43 characters)")
      .optional(),
    /** How long a sign-in or reauthentication counts as recent for sensitive actions. */
    REAUTH_WINDOW_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
    /** Most live sessions one account may hold; signing in beyond it signs out the least recently used. */
    MAX_SESSIONS_PER_USER: z.coerce.number().int().min(1).max(200).default(20),

    /** Mainnet broadcasting is blocked unless explicitly enabled (after audit). */
    ALLOW_MAINNET: bool(false),
    /** Kill switch: refuse new outgoing transactions (transfers, payments, contract calls, swaps). Revoking approvals stays allowed. */
    TRANSACTIONS_PAUSED: bool(false),
    RPC_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(10_000),
    /** Optional TronGrid key; sent only to *.trongrid.io endpoints. */
    TRONGRID_API_KEY: z.string().optional(),

    /** Push delivery for the mobile app: "expo" sends through Expo's push service (APNs/FCM), "none" keeps notifications in-app only. */
    PUSH_PROVIDER: z.enum(["none", "expo"]).default("none"),
    /** Optional: required only when "enhanced push security" is turned on for the Expo project. */
    EXPO_ACCESS_TOKEN: z.string().optional(),

    JOBS_ENABLED: bool(true),
    TX_MONITOR_INTERVAL_MS: z.coerce.number().int().min(1000).default(10_000),

    /** Scheduled deletion of expired operational records (sessions, codes, idempotency keys...). Needs JOBS_ENABLED. */
    RETENTION_ENABLED: bool(true),
    RETENTION_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(7 * 24 * 60).default(360),
    /** Rows per DELETE statement, and statements per table per run. */
    RETENTION_BATCH_SIZE: z.coerce.number().int().min(1).max(50_000).default(1_000),
    RETENTION_MAX_BATCHES: z.coerce.number().int().min(1).max(10_000).default(50),
    /** Days after deactivation before the account's personal data is scrubbed (runs with the retention job). */
    ACCOUNT_ERASURE_GRACE_DAYS: z.coerce.number().int().min(1).max(3650).default(30),

    /** Incoming-transfer indexer. Off by default: it reads every new block of every enabled network. */
    INDEXER_ENABLED: bool(false),
    INDEXER_INTERVAL_MS: z.coerce.number().int().min(1000).default(15_000),
    /** Blocks scanned per network per tick (EVM, TRON) */
    INDEXER_MAX_BLOCKS: z.coerce.number().int().min(1).max(2_000).default(50),
    /** How far behind the head the first scan starts (historical sync window) */
    INDEXER_BACKFILL_BLOCKS: z.coerce.number().int().min(0).max(1_000_000).default(500),
    /** Scan block bodies for native transfers (one RPC call per block). Token logs are always scanned. */
    INDEXER_NATIVE_SCAN: bool(true),

    MARKET_DATA_PROVIDER: z.enum(["coingecko", "none"]).default("none"),
    MARKET_DATA_API_KEY: z.string().optional(),
    MARKET_DATA_PLAN: z.enum(["demo", "pro"]).default("demo"),
    /** Prices older than this are flagged stale */
    PRICE_STALE_SECONDS: z.coerce.number().int().min(10).default(300),
    /** Exchange rates older than this are flagged stale */
    FX_STALE_SECONDS: z.coerce.number().int().min(60).default(21600),

    SWAP_PROVIDER: z.enum(["lifi", "none"]).default("none"),
    LIFI_API_KEY: z.string().optional(),
    LIFI_INTEGRATOR: z.string().default("payzen"),

    /** PAYZEN AI assistant. "none": the assistant says it isn't set up (nothing is generated locally). */
    AI_PROVIDER: z.enum(["none", "anthropic"]).default("none"),
    /** Server-side only; never sent to clients. */
    ANTHROPIC_API_KEY: z.string().optional(),
    AI_MODEL: z.string().min(1).default("claude-opus-5-5"),
    /** How much the model thinks before answering; "low" suits short chat answers */
    AI_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
    AI_MAX_TOKENS: z.coerce.number().int().min(256).max(32_000).default(8_000),
    AI_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(300_000).default(60_000),
    /** Questions per user per rolling 24 hours */
    AI_DAILY_MESSAGE_LIMIT: z.coerce.number().int().min(1).max(1_000).default(50),
    /** Conversations are deleted this many days after their last message */
    AI_HISTORY_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    EMAIL_PROVIDER: z.enum(["log", "resend"]).default("log"),
    EMAIL_PROVIDER_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("PAYZEN <no-reply@payzen.local>"),

    /** Text messages for phone verification. "none" turns phone verification off; "log" is development/test only. */
    SMS_PROVIDER: z.enum(["none", "log", "twilio"]).default("none"),
    TWILIO_ACCOUNT_SID: z.string().regex(/^AC[0-9a-fA-F]{32}$/, "a Twilio Account SID (AC…)").optional(),
    TWILIO_AUTH_TOKEN: z.string().min(16).optional(),
    /** Sending number in E.164, or a Messaging Service SID (MG…) */
    SMS_FROM: z.string().regex(/^(\+[1-9]\d{6,14}|MG[0-9a-fA-F]{32})$/, "an E.164 number or a Messaging Service SID (MG…)").optional(),
  })
  .superRefine((env, ctx) => {
    if ((env.APP_ENV === "staging" || env.APP_ENV === "production") && env.NODE_ENV !== "production")
      ctx.addIssue({ code: "custom", path: ["NODE_ENV"], message: `must be "production" when APP_ENV=${env.APP_ENV}` });
    if (env.NODE_ENV === "production" && env.LOG_FORMAT === "pretty")
      ctx.addIssue({ code: "custom", path: ["LOG_FORMAT"], message: "pretty logs need a dev dependency; use json in production" });
    if (env.NODE_ENV === "production") {
      if (!env.COOKIE_SECURE) ctx.addIssue({ code: "custom", path: ["COOKIE_SECURE"], message: "must be true in production" });
      if (env.EMAIL_PROVIDER === "log")
        ctx.addIssue({ code: "custom", path: ["EMAIL_PROVIDER"], message: "'log' is development-only; configure a real provider" });
      if (env.SMS_PROVIDER === "log")
        ctx.addIssue({ code: "custom", path: ["SMS_PROVIDER"], message: "'log' is development-only; use 'twilio' or 'none'" });
      if (env.CORS_ORIGINS.length === 0) ctx.addIssue({ code: "custom", path: ["CORS_ORIGINS"], message: "required in production" });
    }
    if (env.AI_PROVIDER === "anthropic" && !env.ANTHROPIC_API_KEY)
      ctx.addIssue({ code: "custom", path: ["ANTHROPIC_API_KEY"], message: "required when AI_PROVIDER=anthropic" });
    if (env.MFA_ENCRYPTION_KEY && env.MFA_ENCRYPTION_KEY === env.SESSION_SECRET)
      ctx.addIssue({ code: "custom", path: ["MFA_ENCRYPTION_KEY"], message: "must differ from SESSION_SECRET" });
    if (env.MFA_ENCRYPTION_KEY_PREVIOUS && !env.MFA_ENCRYPTION_KEY)
      ctx.addIssue({ code: "custom", path: ["MFA_ENCRYPTION_KEY_PREVIOUS"], message: "set MFA_ENCRYPTION_KEY (the new key) too" });
    if (env.MFA_ENCRYPTION_KEY_PREVIOUS && [env.MFA_ENCRYPTION_KEY, env.SESSION_SECRET].includes(env.MFA_ENCRYPTION_KEY_PREVIOUS))
      ctx.addIssue({ code: "custom", path: ["MFA_ENCRYPTION_KEY_PREVIOUS"], message: "must differ from MFA_ENCRYPTION_KEY and SESSION_SECRET" });
    if (env.EMAIL_PROVIDER !== "log" && !env.EMAIL_PROVIDER_KEY)
      ctx.addIssue({ code: "custom", path: ["EMAIL_PROVIDER_KEY"], message: "required for the selected EMAIL_PROVIDER" });
    if (env.SMS_PROVIDER === "twilio")
      for (const key of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SMS_FROM"] as const)
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: "required when SMS_PROVIDER=twilio" });
    if (env.MARKET_DATA_PROVIDER === "coingecko" && !env.MARKET_DATA_API_KEY)
      ctx.addIssue({ code: "custom", path: ["MARKET_DATA_API_KEY"], message: "required when MARKET_DATA_PROVIDER=coingecko" });
  })
  .transform((env) => ({
    ...env,
    APP_ENV: env.APP_ENV ?? env.NODE_ENV,
    LOG_FORMAT: env.LOG_FORMAT ?? (env.NODE_ENV === "development" ? "pretty" : "json"),
    SHUTDOWN_DRAIN_MS: env.SHUTDOWN_DRAIN_MS ?? (env.NODE_ENV === "production" ? 5_000 : 0),
  }));

export type Env = z.infer<typeof EnvSchema> & {
  /** networkId → ordered RPC URLs */
  rpcUrls: Record<string, string[]>;
};

export function parseRpcUrls(source: NodeJS.ProcessEnv): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(source)) {
    const m = /^RPC_URLS_([A-Z0-9_]+)$/.exec(k);
    if (!m?.[1] || !v) continue;
    const id = m[1].toLowerCase().replace(/_/g, "-");
    const urls = v.split(",").map((s) => s.trim()).filter(Boolean);
    for (const u of urls) {
      if (!/^(https|wss?|http):\/\//.test(u)) throw new Error(`Invalid RPC URL in ${k}`);
    }
    out[id] = urls;
  }
  return out;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // An empty value means "not set" (`METRICS_TOKEN=` copied from .env.example, or a blank
  // field in a hosting dashboard), so optional settings fall back to their defaults.
  const set = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = EnvSchema.safeParse(set);
  if (!parsed.success) {
    // Print names and messages only, never values.
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  return { ...parsed.data, rpcUrls: parseRpcUrls(source) };
}

export const ENV = Symbol("ENV");
