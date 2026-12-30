import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";
import { maskEmail, maskPhone } from "../../src/modules/users/account-identity.service.js";
import { SmsService } from "../../src/modules/sms/sms.service.js";
import { normaliseUsername, usernameRefusal } from "../../src/modules/users/usernames.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db", SESSION_SECRET: "x".repeat(43) };
const SID = `AC${"a".repeat(32)}`;
const TOKEN = "twilio-auth-token-for-tests";
const MSG = { to: "+919876543210", text: "Your PAYZEN code is 123456.", template: "phone-verification", vars: { code: "123456" } };

function twilio(respond: (url: string, init: RequestInit) => Response | Promise<Response>, from = "+15005550006") {
  const calls: { url: string; init: RequestInit }[] = [];
  const env = loadEnv({ ...base, SMS_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, SMS_FROM: from });
  const fetchFake = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond(String(input), init ?? {});
  }) as typeof fetch;
  return { sms: new SmsService(env, fetchFake), calls };
}

describe("sms config", () => {
  it("is off by default", () => {
    const env = loadEnv(base);
    expect(env.SMS_PROVIDER).toBe("none");
    expect(new SmsService(env, fetch).available).toBe(false);
  });

  it("refuses the log provider in production and needs every Twilio setting", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "production", SMS_PROVIDER: "log" })).toThrow(/SMS_PROVIDER: 'log' is development-only/);
    expect(() => loadEnv({ ...base, SMS_PROVIDER: "twilio" })).toThrow(/TWILIO_ACCOUNT_SID[\s\S]*TWILIO_AUTH_TOKEN[\s\S]*SMS_FROM/);
    expect(() => loadEnv({ ...base, SMS_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: "nope", TWILIO_AUTH_TOKEN: TOKEN, SMS_FROM: "+15005550006" })).toThrow(/TWILIO_ACCOUNT_SID/);
  });
});

describe("sms providers", () => {
  it("none refuses to send, so nothing can be verified", async () => {
    const sms = new SmsService(loadEnv(base), fetch);
    await expect(sms.send(MSG)).rejects.toMatchObject({ code: "SMS_UNAVAILABLE", status: 503 });
    expect(sms.outbox).toHaveLength(0);
  });

  it("twilio posts the message with basic auth and the sending number", async () => {
    const { sms, calls } = twilio(() => new Response("{}", { status: 201 }));
    await sms.send(MSG);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`);
    const body = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(body)).toEqual({ To: "+919876543210", Body: MSG.text, From: "+15005550006" });
    expect(sms.outbox).toHaveLength(0); // real providers keep no copy
  });

  it("twilio uses a Messaging Service SID when one is configured", async () => {
    const mg = `MG${"b".repeat(32)}`;
    const { sms, calls } = twilio(() => new Response("{}", { status: 201 }), mg);
    await sms.send(MSG);
    const body = new URLSearchParams(String(calls[0]!.init.body));
    expect(body.get("MessagingServiceSid")).toBe(mg);
    expect(body.has("From")).toBe(false);
  });

  it("reports rejected and unreachable sends without echoing the provider's answer", async () => {
    const rejected = twilio(() => new Response(JSON.stringify({ message: "secret provider detail" }), { status: 400 }));
    const err = await rejected.sms.send(MSG).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 502 });
    expect(String((err as Error).message)).not.toContain("secret provider detail");

    const down = twilio(() => Promise.reject(new TypeError("fetch failed")));
    await expect(down.sms.send(MSG)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 502 });
  });
});

describe("identity helpers", () => {
  it("masks addresses and numbers for notices and logs", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("j•••@example.com");
    expect(maskPhone("+919876543210")).toBe("+91 •••• 3210");
    expect(maskPhone("garbage")).toBe("••••");
  });

  it("normalises and checks usernames", () => {
    expect(normaliseUsername("  @Ada_L ")).toBe("ada_l");
    expect(usernameRefusal("ada_l")).toBeNull();
    expect(usernameRefusal("ab")).toBe("invalid");
    expect(usernameRefusal("ada-l")).toBe("invalid");
    expect(usernameRefusal("support")).toBe("reserved");
    expect(usernameRefusal("payzen_ops")).toBe("reserved");
  });
});
