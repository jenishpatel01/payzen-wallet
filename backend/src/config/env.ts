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
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    /** Public URL of the web app, used in emails and payment links */
    APP_BASE_URL: z.url().default("http://localhost:6969"),
    /** Exact origins allowed for CORS + Origin checks */
    CORS_ORIGINS: csv,
    /** Number of trusted reverse proxies in front of the API (Express "trust proxy") */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),

    /** HMAC key for CSRF tokens and challenge hashing. 32+ random bytes. */
    SESSION_SECRET: z.string().min(43, "SESSION_SECRET must be at least 32 random bytes (base64url)"),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(24 * 7),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(60 * 24 * 7).default(60 * 12),
    COOKIE_SECURE: bool(true),
    /** Require an emailed code when signing in from an unrecognised device */
    LOGIN_OTP_NEW_DEVICE: bool(true),

    /** Mainnet broadcasting is blocked unless explicitly enabled (after audit). */
    ALLOW_MAINNET: bool(false),
    RPC_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(10_000),
    /** Optional TronGrid key; sent only to *.trongrid.io endpoints. */
    TRONGRID_API_KEY: z.string().optional(),

    /** Push delivery for the mobile app: "expo" sends through Expo's push service (APNs/FCM), "none" keeps notifications in-app only. */
    PUSH_PROVIDER: z.enum(["none", "expo"]).default("none"),
    /** Optional: required only when "enhanced push security" is turned on for the Expo project. */
    EXPO_ACCESS_TOKEN: z.string().optional(),

    JOBS_ENABLED: bool(true),
    TX_MONITOR_INTERVAL_MS: z.coerce.number().int().min(1000).default(10_000),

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

    SWAP_PROVIDER: z.enum(["lifi", "none"]).default("none"),
    LIFI_API_KEY: z.string().optional(),
    LIFI_INTEGRATOR: z.string().default("payzen"),

    EMAIL_PROVIDER: z.enum(["log", "resend"]).default("log"),
    EMAIL_PROVIDER_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("PAYZEN <no-reply@payzen.local>"),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (!env.COOKIE_SECURE) ctx.addIssue({ code: "custom", path: ["COOKIE_SECURE"], message: "must be true in production" });
      if (env.EMAIL_PROVIDER === "log")
        ctx.addIssue({ code: "custom", path: ["EMAIL_PROVIDER"], message: "'log' is development-only; configure a real provider" });
      if (env.CORS_ORIGINS.length === 0) ctx.addIssue({ code: "custom", path: ["CORS_ORIGINS"], message: "required in production" });
    }
    if (env.EMAIL_PROVIDER !== "log" && !env.EMAIL_PROVIDER_KEY)
      ctx.addIssue({ code: "custom", path: ["EMAIL_PROVIDER_KEY"], message: "required for the selected EMAIL_PROVIDER" });
    if (env.MARKET_DATA_PROVIDER === "coingecko" && !env.MARKET_DATA_API_KEY)
      ctx.addIssue({ code: "custom", path: ["MARKET_DATA_API_KEY"], message: "required when MARKET_DATA_PROVIDER=coingecko" });
  });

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
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Print names and messages only, never values.
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  return { ...parsed.data, rpcUrls: parseRpcUrls(source) };
}

export const ENV = Symbol("ENV");
