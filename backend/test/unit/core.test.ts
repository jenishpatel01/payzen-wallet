import { HttpRequestError } from "viem";
import { describe, expect, it } from "vitest";
import { Decimal, fiatValue, fromBaseUnits, money, toBaseUnits } from "../../src/common/amounts.js";
import { decodeCursor, encodeCursor } from "../../src/common/pagination.js";
import { ipPrefix, redact, scrubText, serializeError } from "../../src/common/redact.js";
import { loadEnv, parseRpcUrls } from "../../src/config/env.js";
import { PasswordService } from "../../src/modules/auth/password.service.js";
import { describeUserAgent } from "../../src/modules/auth/session.service.js";
import { compareEvmTx, isTransportFailure } from "../../src/modules/chains/evm.adapter.js";
import { lookalike } from "../../src/modules/copilot/copilot.service.js";
import { parseJsonExact } from "../../src/modules/market/market.module.js";
import { advance } from "../../src/modules/payments/payments.service.js";

describe("amounts (exact, no floating point)", () => {
  it.each([
    ["1", 18, 10n ** 18n],
    ["0.1", 18, 10n ** 17n],
    ["12.345678", 6, 12_345_678n],
    ["0.000000000000000001", 18, 1n],
    ["115792089237316195423570985008687907853269984665640564039457.584007913129639935", 18, (1n << 256n) - 1n],
  ])("toBaseUnits(%s, %i)", (s, d, expected) => {
    expect(toBaseUnits(s, d)).toBe(expected);
    expect(fromBaseUnits(expected, d)).toBe(s);
  });

  it("rejects more decimals than the asset supports and non-decimal input", () => {
    expect(() => toBaseUnits("1.0000001", 6)).toThrow(/at most 6 decimal/);
    expect(() => toBaseUnits("1e18", 18)).toThrow();
    expect(() => toBaseUnits("-1", 18)).toThrow();
  });

  it("does what floats can't", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(fromBaseUnits(toBaseUnits("0.1", 18) + toBaseUnits("0.2", 18), 18)).toBe("0.3");
    expect(money(fiatValue(toBaseUnits("0.1", 18), 18, "3051.27"))).toBe("305.13");
    expect(money(new Decimal("2.675"), 2)).toBe("2.68");
  });
});

describe("config", () => {
  const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db", SESSION_SECRET: "x".repeat(43) };
  it("fails fast with names but never values", () => {
    expect(() => loadEnv({ DATABASE_URL: "mysql://secret-host" })).toThrow(/DATABASE_URL: must be a postgres:\/\/ URL[\s\S]*SESSION_SECRET/);
    try {
      loadEnv({ DATABASE_URL: "mysql://secret-host" });
    } catch (e) {
      expect(String(e)).not.toContain("secret-host");
    }
  });
  it("applies safe defaults: mainnet off, secure cookies on", () => {
    const env = loadEnv(base);
    expect(env.ALLOW_MAINNET).toBe(false);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.EMAIL_PROVIDER).toBe("log");
  });
  it("refuses unsafe production settings", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production", COOKIE_SECURE: "false" })).toThrow(/COOKIE_SECURE[\s\S]*EMAIL_PROVIDER[\s\S]*CORS_ORIGINS/);
  });
  it("requires provider keys for enabled providers", () => {
    expect(() => loadEnv({ ...base, MARKET_DATA_PROVIDER: "coingecko" })).toThrow(/MARKET_DATA_API_KEY/);
  });
  it("parses RPC URL lists per network", () => {
    expect(parseRpcUrls({ RPC_URLS_ETHEREUM_SEPOLIA: "https://a, https://b", OTHER: "x" })).toEqual({ "ethereum-sepolia": ["https://a", "https://b"] });
    expect(() => parseRpcUrls({ RPC_URLS_X: "ftp://nope" })).toThrow();
  });
});

describe("redaction", () => {
  it("removes secrets recursively and truncates IPs", () => {
    const out = redact({ email: "a@b.c", password: "p", nested: { otpCode: "123456", signedTransaction: "0x..", list: [{ mnemonic: "words" }] } });
    expect(out).toEqual({ email: "a@b.c", password: "[REDACTED]", nested: { otpCode: "[REDACTED]", signedTransaction: "[REDACTED]", list: [{ mnemonic: "[REDACTED]" }] } });
    expect(ipPrefix("203.0.113.77")).toBe("203.0.113.0/24");
    expect(ipPrefix("::ffff:10.1.2.3")).toBe("10.1.2.0/24");
    expect(ipPrefix("2001:db8:abcd:12::1")).toBe("2001:db8:abcd::/48");
  });

  it("cuts URLs, connection strings and bearer tokens out of error text", () => {
    expect(scrubText("URL: https://eth-sepolia.g.alchemy.com/v2/KEY123?x=1 failed")).toBe("URL: https://eth-sepolia.g.alchemy.com/[redacted] failed");
    expect(scrubText("connect postgresql://app:hunter2@db.internal:5432/payzen")).toBe("connect postgresql://db.internal:5432/[redacted]");
    expect(scrubText("header Bearer abcdefghijklmnop")).toBe("header Bearer [REDACTED]");
  });

  it("serializes errors (and their causes) for logs without provider keys or extra properties", () => {
    const rpc = new HttpRequestError({ url: "https://rpc.example/v2/SECRETKEY?apikey=QSECRET", body: { method: "eth_blockNumber" }, status: 401 });
    const wrapped = Object.assign(new Error("RPC unavailable for ethereum-sepolia", { cause: rpc }), { config: { headers: { authorization: "Bearer x" } } });
    const out = JSON.stringify(serializeError(wrapped));
    expect(out).not.toMatch(/SECRETKEY|QSECRET|authorization|eth_blockNumber/);
    expect(out).toMatch(/RPC unavailable for ethereum-sepolia/);
    expect(out).toMatch(/rpc\.example\/\[redacted\]/);
    expect(serializeError(undefined)).toBeUndefined();
  });
});

describe("password policy", () => {
  const p = new PasswordService();
  it("matches the signup screen rule", () => {
    expect(() => p.assertStrong("Short1!")).toThrow();
    expect(() => p.assertStrong("alllowercase-123")).toThrow(/upper-case/);
    expect(() => p.assertStrong("Valid-Password-9")).not.toThrow();
    expect(() => p.assertStrong("Jenny-Rocks-2026", { email: "jenny@x.io" })).toThrow(/email/);
  });
  it("hashes with Argon2id and verifies", async () => {
    const h = await p.hash("Valid-Password-9");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await p.verify(h, "Valid-Password-9")).toBe(true);
    expect(await p.verify(h, "nope")).toBe(false);
    expect(await p.verify(null, "anything")).toBe(false);
  });
});

describe("helpers", () => {
  it("cursor round-trips and rejects garbage", () => {
    const at = new Date("2026-11-28T10:00:00.000Z");
    expect(decodeCursor(encodeCursor(at, "abc"))).toEqual({ at, id: "abc" });
    expect(() => decodeCursor("not-a-cursor")).toThrow();
  });
  it("advances schedules without month-end drift", () => {
    expect(advance(new Date("2026-01-31T09:00:00Z"), "MONTHLY").toISOString()).toBe("2026-02-28T09:00:00.000Z");
    expect(advance(new Date("2026-11-30T09:00:00Z"), "QUARTERLY").toISOString()).toBe("2027-02-28T09:00:00.000Z");
    expect(advance(new Date("2026-12-28T00:00:00Z"), "WEEKLY").toISOString()).toBe("2027-01-04T00:00:00.000Z");
  });
  it("flags address-poisoning lookalikes", () => {
    const real = "0x1234aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa5678";
    expect(lookalike(real, "0x1234bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb5678", true)).toBe(true);
    expect(lookalike(real, real, true)).toBe(false);
    expect(lookalike(real, "0x9999bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb5678", true)).toBe(false);
  });
  it("compares EVM transactions on the fields that move money", () => {
    const prepared = { chainId: 11155111, to: "0xAbC0000000000000000000000000000000000001", value: "5", data: "0x" };
    expect(compareEvmTx(prepared, { chainId: 11155111, to: "0xabc0000000000000000000000000000000000001", value: 5n, data: undefined })).toEqual([]);
    expect(compareEvmTx(prepared, { chainId: 1, to: "0xdef0000000000000000000000000000000000001", value: 6n, data: "0x12" })).toEqual(["chainId differs", "destination differs", "value differs", "call data differs"]);
  });
  it("detects wrapped transport failures", () => {
    const inner = new HttpRequestError({ url: "https://x", status: 503 });
    expect(isTransportFailure(inner)).toBe(true);
    expect(isTransportFailure(Object.assign(new Error("call failed"), { name: "CallExecutionError", cause: inner }))).toBe(true);
    expect(isTransportFailure(new Error("execution reverted"))).toBe(false);
  });
  it("parses provider JSON numbers exactly", () => {
    const v = parseJsonExact('{"p": 3051.270000000000000001}') as { p: { __num: string } };
    expect(v.p.__num).toBe("3051.270000000000000001");
  });
  it("names devices from the user agent (display only)", () => {
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36")).toEqual({ name: "Chrome on Windows", platform: "WINDOWS" });
    expect(describeUserAgent(null).platform).toBe("UNKNOWN");
  });
});
