import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SmsService } from "../../src/modules/sms/sms.service.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";

/** Signs the same user in on another device (new-device email code included) and returns that agent. */
async function otherDevice(ctx: TestContext, email: string) {
  const agent = request.agent(ctx.app.getHttpServer());
  const login = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  expect(login.body.data.status).toBe("OTP_REQUIRED");
  const code = ctx.mail.latest(email, "login-otp")!.vars!.code!;
  const ok = await agent.post("/api/v1/auth/login/verify").send({ challengeId: login.body.data.challengeId, code });
  expect(ok.body.data.status).toBe("AUTHENTICATED");
  return agent;
}

const stale = (ctx: TestContext, s: Session) =>
  ctx.prisma.userSession.updateMany({ where: { userId: s.userId }, data: { authenticatedAt: new Date(Date.now() - 3_600_000) } });

describe("profile and account identity", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ envOverrides: { SMS_PROVIDER: "log" } });
  });
  afterAll(async () => ctx?.app.close());
  beforeEach(async () => resetDb(ctx.prisma, ctx.app));

  describe("names", () => {
    it("saves first name, last name and nickname, and clears them with null", async () => {
      const s = await signUp(ctx, "ada@example.com");
      const res = await api(s).patch("/users/me", { firstName: " Ada ", lastName: "Lovelace", nickname: "Countess" });
      expect(res.status).toBe(200);
      expect(res.body.data.profile).toMatchObject({ firstName: "Ada", lastName: "Lovelace", nickname: "Countess", displayName: "Test User" });
      const cleared = await api(s).patch("/users/me", { nickname: null });
      expect(cleared.body.data.profile).toMatchObject({ firstName: "Ada", nickname: null });
    });

    it("refuses control characters, over-long names and unknown fields", async () => {
      const s = await signUp(ctx, "ada@example.com");
      for (const body of [{ firstName: "Ada\u0000" }, { lastName: "Love\nlace" }, { nickname: "x".repeat(41) }, { firstName: "x".repeat(51) }, { email: "x@example.com" }]) {
        const res = await api(s).patch("/users/me", body);
        expect(res.status, JSON.stringify(body)).toBe(422);
      }
      const me = await api(s).get("/users/me");
      expect(me.body.data.profile).toMatchObject({ firstName: null, lastName: null, nickname: null });
    });
  });

  describe("username availability", () => {
    it("reports invalid, reserved, taken, current and free usernames", async () => {
      const ada = await signUp(ctx, "ada@example.com");
      const bob = await signUp(ctx, "bob@example.com");
      expect((await api(bob).put("/users/me/username", { username: "bob" })).status).toBe(200);
      expect((await api(ada).put("/users/me/username", { username: "ada" })).status).toBe(200);

      const check = async (u: string) => (await api(ada).get(`/users/me/username-availability?username=${encodeURIComponent(u)}`)).body.data;
      expect(await check("a!")).toMatchObject({ available: false, reason: "invalid" });
      expect(await check("admin")).toMatchObject({ available: false, reason: "reserved" });
      expect(await check("payzen_help")).toMatchObject({ available: false, reason: "reserved" });
      expect(await check("@Bob")).toMatchObject({ username: "bob", available: false, reason: "taken" });
      expect(await check("ada")).toMatchObject({ available: true, reason: "current" });
      expect(await check("ada_l")).toMatchObject({ available: true, reason: null });
    });

    it("refuses reserved names when claiming, including anything starting with payzen", async () => {
      const s = await signUp(ctx, "ada@example.com");
      for (const username of ["support", "payzenteam", "PayZen_Official"]) {
        const res = await api(s).put("/users/me/username", { username });
        expect(res.status, username).toBe(409);
      }
      expect((await api(s).put("/users/me/username", { username: "ada_l" })).status).toBe(200);
    });

    it("needs a session", async () => {
      expect((await ctx.http.get("/api/v1/users/me/username-availability?username=ada")).status).toBe(401);
    });
  });

  describe("email change", () => {
    it("needs a recent sign-in to start", async () => {
      const s = await signUp(ctx, "ada@example.com");
      await stale(ctx, s);
      const res = await api(s).post("/users/me/email", { newEmail: "ada@new.example" });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("REAUTHENTICATION_REQUIRED");
      expect(ctx.mail.latest("ada@new.example")).toBeUndefined();
    });

    it("changes the email only after the code sent to the new address, then signs out other sessions", async () => {
      const s = await signUp(ctx, "ada@example.com");
      const other = await otherDevice(ctx, "ada@example.com");

      const start = await api(s).post("/users/me/email", { newEmail: " Ada@New.Example " });
      expect(start.status).toBe(200);
      expect(start.body.data.pendingEmail).toBe("ada@new.example");
      const code = ctx.mail.latest("ada@new.example", "email-change-code")!.vars!.code!;
      expect(JSON.stringify(start.body)).not.toContain(code);
      expect(ctx.mail.latest("ada@example.com", "email-change-requested")!.text).toContain("a•••@new.example");

      // Nothing has changed yet.
      const pending = await api(s).get("/users/me");
      expect(pending.body.data).toMatchObject({ email: "ada@example.com", pendingEmail: { value: "ada@new.example" } });

      const wrong = await api(s).post("/users/me/email/verify", { code: code === "000000" ? "111111" : "000000" });
      expect(wrong.status).toBe(422);
      expect(wrong.body.error.code).toBe("INVALID_CODE");

      const ok = await api(s).post("/users/me/email/verify", { code });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ email: "ada@new.example", otherSessionsRevoked: 1 });

      const me = await api(s).get("/users/me");
      expect(me.body.data).toMatchObject({ email: "ada@new.example", emailVerified: true, pendingEmail: null });
      expect((await other.get("/api/v1/users/me")).status).toBe(401);
      expect(ctx.mail.latest("ada@example.com", "email-changed")).toBeDefined();

      // The code is single-use, and sign-in now works with the new address only.
      expect((await api(s).post("/users/me/email/verify", { code })).status).toBe(422);
      const oldLogin = await ctx.http.post("/api/v1/auth/login").send({ email: "ada@example.com", password: PASSWORD });
      expect(oldLogin.status).toBe(401);
      const newLogin = await s.agent.post("/api/v1/auth/login").send({ email: "ada@new.example", password: PASSWORD });
      expect(newLogin.body.data.status).toBe("AUTHENTICATED");

      const events = await ctx.prisma.securityEvent.findMany({ where: { userId: s.userId, type: { in: ["EMAIL_CHANGE_REQUESTED", "EMAIL_CHANGED"] } } });
      expect(events.map((e) => e.type).sort()).toEqual(["EMAIL_CHANGED", "EMAIL_CHANGE_REQUESTED"]);
      expect(JSON.stringify(events)).not.toContain("ada@new.example");
      expect(JSON.stringify(events)).not.toContain(code);
    });

    it("answers the same for an address that belongs to another account, but never sends it a code", async () => {
      const s = await signUp(ctx, "ada@example.com");
      await signUp(ctx, "bob@example.com");

      const res = await api(s).post("/users/me/email", { newEmail: "bob@example.com" });
      expect(res.status).toBe(200);
      expect(res.body.data.pendingEmail).toBe("bob@example.com");
      expect(ctx.mail.latest("bob@example.com", "email-change-existing")).toBeDefined();
      expect(ctx.mail.latest("bob@example.com", "email-change-code")).toBeUndefined();

      // Without the code nothing can complete; the attempt budget runs out.
      for (let i = 0; i < 6; i++) expect((await api(s).post("/users/me/email/verify", { code: String(100000 + i) })).status).toBe(422);
      const ada = await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId } });
      expect(ada.email).toBe("ada@example.com");
    });

    it("refuses the current address and can be cancelled", async () => {
      const s = await signUp(ctx, "ada@example.com");
      expect((await api(s).post("/users/me/email", { newEmail: "ADA@example.com" })).status).toBe(422);
      expect((await api(s).post("/users/me/email", { newEmail: "not-an-email" })).status).toBe(422);

      await api(s).post("/users/me/email", { newEmail: "ada@new.example" });
      const code = ctx.mail.latest("ada@new.example", "email-change-code")!.vars!.code!;
      expect((await api(s).del("/users/me/email/pending")).body.data).toEqual({ cancelled: true });
      expect((await api(s).get("/users/me")).body.data.pendingEmail).toBeNull();
      expect((await api(s).post("/users/me/email/verify", { code })).status).toBe(422);
    });
  });

  describe("phone", () => {
    it("lists countries with calling codes", async () => {
      const s = await signUp(ctx, "ada@example.com");
      const res = await api(s).get("/users/me/phone/countries");
      expect(res.body.data).toEqual(expect.arrayContaining([{ country: "IN", callingCode: "91", name: "India" }, { country: "GB", callingCode: "44", name: "United Kingdom" }]));
    });

    it("verifies a number by SMS code and stores it in E.164", async () => {
      const s = await signUp(ctx, "ada@example.com");
      const sms = ctx.app.get(SmsService);

      const bad = await api(s).post("/users/me/phone", { country: "IN", number: "12345" });
      expect(bad.status).toBe(422);
      expect(sms.outbox).toHaveLength(0);

      const start = await api(s).post("/users/me/phone", { country: "in", number: "098765 43210" });
      expect(start.status).toBe(200);
      expect(start.body.data.pendingPhone).toBe("+919876543210");
      const code = sms.latest("+919876543210", "phone-verification")!.vars!.code!;
      expect(JSON.stringify(start.body)).not.toContain(code);

      // Not verified until the code is entered.
      const before = await api(s).get("/users/me");
      expect(before.body.data.phone).toMatchObject({ number: null, verified: false, pending: { value: "+919876543210" } });

      expect((await api(s).post("/users/me/phone/verify", { code: "12345" })).status).toBe(422);
      const ok = await api(s).post("/users/me/phone/verify", { code });
      expect(ok.status).toBe(200);
      const after = await api(s).get("/users/me");
      expect(after.body.data.phone).toEqual({ number: "+919876543210", verified: true, pending: null });

      expect((await api(s).post("/users/me/phone", { country: "IN", number: "+91 98765 43210" })).status).toBe(422); // already verified
      const event = await ctx.prisma.securityEvent.findFirstOrThrow({ where: { userId: s.userId, type: "PHONE_VERIFIED" } });
      expect(JSON.stringify(event)).not.toContain("9876543210");
    });

    it("needs a recent sign-in to add or remove a number", async () => {
      const s = await signUp(ctx, "ada@example.com");
      await ctx.prisma.user.update({ where: { id: s.userId }, data: { phoneE164: "+447700900123", phoneVerifiedAt: new Date() } });
      await stale(ctx, s);
      expect((await api(s).post("/users/me/phone", { country: "GB", number: "07700 900456" })).body.error.code).toBe("REAUTHENTICATION_REQUIRED");
      expect((await api(s).del("/users/me/phone")).body.error.code).toBe("REAUTHENTICATION_REQUIRED");
      await ctx.prisma.userSession.updateMany({ where: { userId: s.userId }, data: { authenticatedAt: new Date() } });
      expect((await api(s).del("/users/me/phone")).body.data).toEqual({ removed: true });
      expect((await api(s).get("/users/me")).body.data.phone).toEqual({ number: null, verified: false, pending: null });
    });
  });
});

describe("phone verification without an SMS provider", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ envOverrides: { SMS_PROVIDER: "none" } });
  });
  afterAll(async () => ctx?.app.close());
  beforeEach(async () => resetDb(ctx.prisma, ctx.app));

  it("says SMS isn't set up and stores nothing", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const res = await api(s).post("/users/me/phone", { country: "IN", number: "9876543210" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SMS_UNAVAILABLE");
    expect(await ctx.prisma.authChallenge.count({ where: { userId: s.userId, purpose: "PHONE_VERIFICATION" } })).toBe(0);
    expect((await api(s).get("/users/me")).body.data.phone).toEqual({ number: null, verified: false, pending: null });
  });
});
