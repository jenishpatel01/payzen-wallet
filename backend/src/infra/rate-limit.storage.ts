import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { type ThrottlerStorage, ThrottlerStorageService } from "@nestjs/throttler";
import type { ThrottlerStorageRecord } from "@nestjs/throttler/dist/throttler-storage-record.interface.js";
import { Redis } from "ioredis";
import { ENV, type Env } from "../config/env.js";
import { MetricsService } from "./metrics.service.js";

/**
 * Sliding-window counter, atomic in Redis. Time comes from the Redis server, so instances with
 * skewed clocks still agree. Hits past the limit are not stored (a flood cannot grow the set),
 * and once a key is over its limit it stays blocked for blockDuration.
 *   KEYS[1] sorted set of hit timestamps, KEYS[2] block marker
 *   ARGV    ttl ms, limit, block ms, unique member
 *   returns {totalHits, msUntilWindowFrees, blocked 0/1, msUntilUnblocked}
 */
const SLIDING_WINDOW = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local block = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ttl)
local hits = redis.call('ZCARD', KEYS[1])
local expireIn = ttl
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
if oldest[2] then expireIn = math.max(1, tonumber(oldest[2]) + ttl - now) end
local blockLeft = redis.call('PTTL', KEYS[2])
if blockLeft > 0 then return {hits + 1, expireIn, 1, blockLeft} end
if hits >= limit then
  if block > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', block)
    return {hits + 1, expireIn, 1, block}
  end
  return {hits + 1, expireIn, 1, expireIn}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], ttl)
return {hits + 1, expireIn, 0, 0}
`;

type RedisWithWindow = Redis & { payzenWindow(hitsKey: string, blockKey: string, ttl: number, limit: number, block: number, member: string): Promise<number[]> };

/**
 * Rate-limit counters shared by every API instance through Redis (REDIS_URL), so limits hold
 * across a horizontally scaled deployment instead of multiplying by the instance count.
 *
 * Fail-safe: when Redis is not configured, not yet connected, or a command fails or times out,
 * the same request is counted by this instance's in-memory limiter instead. Limits then apply
 * per instance (the behaviour before Redis) rather than not at all, and the API keeps serving:
 * a Redis outage must not take login or payments down. Fallbacks are counted in
 * payzen_rate_limit_fallback_total and Redis reachability is payzen_redis_up.
 */
@Injectable()
export class SharedThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly log = new Logger("RateLimit");
  private readonly memory = new ThrottlerStorageService();
  private readonly redis: RedisWithWindow | null = null;
  private wasReady = false;

  constructor(
    @Inject(ENV) env: Env,
    private readonly metrics: MetricsService,
  ) {
    metrics.redisUp.set(0);
    if (!env.REDIS_URL) {
      if (env.APP_ENV === "production" || env.APP_ENV === "staging")
        this.log.warn("REDIS_URL is not set: rate limits are counted per instance (multiply by the instance count)");
      return;
    }
    const redis = new Redis(env.REDIS_URL, {
      // Never queue commands while disconnected: a request must not wait for Redis to come back.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      commandTimeout: env.REDIS_COMMAND_TIMEOUT_MS,
      connectTimeout: 3_000,
      // Reconnect forever with capped backoff; requests use the local limiter meanwhile.
      retryStrategy: (times) => Math.min(times * 500, 5_000),
      keyPrefix: "payzen:rl:",
      lazyConnect: false,
    }) as RedisWithWindow;
    redis.defineCommand("payzenWindow", { numberOfKeys: 2, lua: SLIDING_WINDOW });
    redis.on("ready", () => this.setReady(true));
    redis.on("close", () => this.setReady(false));
    // Connection errors are reported once per transition in setReady; the message may hold the host only.
    redis.on("error", () => undefined);
    this.redis = redis;
  }

  /** "shared" when counters live in Redis right now, "local" otherwise. */
  get mode(): "shared" | "local" {
    return this.redis?.status === "ready" ? "shared" : "local";
  }

  get configured() {
    return this.redis !== null;
  }

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
    if (this.redis && this.redis.status === "ready") {
      try {
        // Hash tag {key}: both keys land in the same slot on Redis Cluster.
        const [totalHits, expireMs, blocked, blockMs] = await this.redis.payzenWindow(`{${key}}:h`, `{${key}}:b`, ttl, limit, blockDuration, randomUUID());
        return {
          totalHits: totalHits!,
          timeToExpire: Math.ceil(expireMs! / 1000),
          isBlocked: blocked === 1,
          timeToBlockExpire: blocked === 1 ? Math.ceil(blockMs! / 1000) : 0,
        };
      } catch (err) {
        this.log.warn(`Redis rate-limit command failed (${(err as Error).name}); counting locally`);
      }
    }
    if (this.redis) this.metrics.rateLimitFallbacks.inc();
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  /** Clears local counters (tests). Redis counters expire on their own. */
  resetLocal() {
    this.memory.storage.clear();
    (this.memory as unknown as { hitExpirations: Map<string, unknown> }).hitExpirations.clear();
  }

  private setReady(ready: boolean) {
    this.metrics.redisUp.set(ready ? 1 : 0);
    if (ready === this.wasReady) return;
    this.wasReady = ready;
    if (ready) this.log.log("Redis connected: rate limits are shared across instances");
    else this.log.warn("Redis unavailable: rate limits fall back to per-instance counting");
  }

  async onApplicationShutdown() {
    this.memory.onApplicationShutdown();
    if (this.redis) await this.redis.quit().catch(() => this.redis?.disconnect());
  }
}
