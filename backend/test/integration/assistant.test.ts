import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AI_PROVIDER, AiUnavailableError, NoAiProvider, type AiProvider, type AiReply, type AiTurn } from "../../src/modules/assistant/ai-provider.js";
import { redactSecrets } from "../../src/modules/assistant/redact.js";
import { RetentionService } from "../../src/modules/retention/retention.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";

/** Test double for the AI provider. It never calls a real service and labels itself "fake". */
class FakeAi implements AiProvider {
  readonly name = "fake";
  readonly configured = true;
  readonly model = "fake-model";
  calls: { system: string; turns: AiTurn[] }[] = [];
  next: () => Promise<AiReply> = async () => ({ kind: "answer", text: "Fixture answer.", model: "fake-model", provider: "fake" });
  reply(input: { system: string; turns: AiTurn[] }) {
    this.calls.push(input);
    return this.next();
  }
}

const PHRASE = "abandon ability able about above absent absorb abstract absurd abuse access accident";

describe("PAYZEN assistant", () => {
  let ctx: TestContext;
  let alice: Session;
  let bob: Session;
  const ai = new FakeAi();

  beforeAll(async () => {
    ctx = await createTestApp({ overrides: [[AI_PROVIDER, ai]], envOverrides: { AI_DAILY_MESSAGE_LIMIT: 3 } });
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma, ctx.app);
    ai.calls = [];
    ai.next = async () => ({ kind: "answer", text: "Fixture answer.", model: "fake-model", provider: "fake" });
    alice = await signUp(ctx, "alice-ai@example.com");
    bob = await signUp(ctx, "bob-ai@example.com");
  });
  afterAll(() => ctx.app.close());

  const ask = (s: Session, body: Record<string, unknown>) => api(s).post("/assistant/messages", body);

  it("answers through the provider and keeps the conversation", async () => {
    const r = await ask(alice, { content: "What is a gas fee?" });
    expect(r.status).toBe(201);
    expect(r.body.data.answer).toMatchObject({ role: "assistant", content: "Fixture answer.", provider: "fake", model: "fake-model" });
    const id = r.body.data.conversationId;
    const second = await ask(alice, { conversationId: id, content: "And on Solana?" });
    expect(second.status).toBe(201);
    expect(ai.calls[1]!.turns.map((t) => t.role)).toEqual(["user", "assistant", "user"]);
    const convo = (await api(alice).get(`/assistant/conversations/${id}`)).body.data;
    expect(convo.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("removes secrets before the provider or the database sees them", async () => {
    const r = await ask(alice, { content: `my phrase is ${PHRASE} and my key 0x${"ab".repeat(32)}, password: hunter22, code 482913` });
    expect(r.status).toBe(201);
    const sent = JSON.stringify(ai.calls[0]);
    for (const secret of ["abandon ability", "abab", "hunter22", "482913"]) expect(sent).not.toContain(secret);
    expect(r.body.data.removed.sort()).toEqual(["one_time_code", "password", "private_key", "recovery_phrase"]);
    const stored = await ctx.prisma.aiMessage.findMany({ where: { userId: alice.userId } });
    for (const m of stored) for (const secret of ["abandon ability", "hunter22", "482913"]) expect(m.content).not.toContain(secret);
  });

  it("states its limits in the system prompt and passes account data as data, only when asked", async () => {
    await ask(alice, { content: "Explain my holdings" });
    expect(ai.calls[0]!.system).toMatch(/cannot move funds/);
    expect(ai.calls[0]!.system).toMatch(/Never ask for or accept a recovery phrase/);
    expect(ai.calls[0]!.turns.at(-1)!.content).not.toContain("<account_data>");
    await ask(alice, { content: "Explain my holdings", shareAccountData: true });
    const last = ai.calls[1]!.turns.at(-1)!.content;
    expect(last).toMatch(/^<account_data>\nDisplay currency: USD\n/);
    expect(last).not.toMatch(/0x[0-9a-f]{40}/i);
  });

  it("says when no provider is configured and never makes an answer up", async () => {
    const off = await createTestApp({ overrides: [[AI_PROVIDER, new NoAiProvider()]] });
    try {
      const s = await signUp(off, "carol-ai@example.com");
      expect((await api(s).get("/assistant/status")).body.data).toMatchObject({ available: false, provider: null });
      const r = await api(s).post("/assistant/messages", { content: "hello" });
      expect(r.status).toBe(503);
      expect(r.body.error).toMatchObject({ code: "AI_UNAVAILABLE" });
      expect(await off.prisma.aiMessage.count({ where: { role: "ASSISTANT" } })).toBe(0);
    } finally {
      await off.app.close();
    }
  });

  it("reports provider failures and stores no answer", async () => {
    ai.next = () => Promise.reject(new AiUnavailableError("PROVIDER_ERROR", "The assistant isn't available right now. Try again later."));
    const r = await ask(alice, { content: "hello" });
    expect(r.status).toBe(502);
    expect(r.body.error.details.reason).toBe("PROVIDER_ERROR");
    expect(await ctx.prisma.aiMessage.count({ where: { userId: alice.userId, role: "ASSISTANT" } })).toBe(0);
  });

  it("shows a declined request as a PAYZEN notice, not as model output", async () => {
    ai.next = async () => ({ kind: "declined", model: "fake-model", provider: "fake" });
    const r = await ask(alice, { content: "something declined" });
    expect(r.body.data.answer).toMatchObject({ role: "notice", content: "The assistant can't help with that request." });
  });

  it("enforces the daily question limit", async () => {
    for (let i = 0; i < 3; i++) expect((await ask(alice, { content: `q${i}` })).status).toBe(201);
    const over = await ask(alice, { content: "one more" });
    expect(over.status).toBe(429);
    expect(ai.calls).toHaveLength(3);
    expect((await ask(bob, { content: "mine" })).status).toBe(201);
  });

  it("keeps conversations private and deletable", async () => {
    const id = (await ask(alice, { content: "hello" })).body.data.conversationId;
    expect((await api(bob).get(`/assistant/conversations/${id}`)).status).toBe(404);
    expect((await ask(bob, { conversationId: id, content: "hi" })).status).toBe(404);
    expect((await api(bob).del(`/assistant/conversations/${id}`)).status).toBe(404);
    expect((await api(bob).get("/assistant/conversations")).body.data).toHaveLength(0);
    expect((await api(alice).del(`/assistant/conversations/${id}`)).status).toBe(200);
    expect(await ctx.prisma.aiMessage.count({ where: { userId: alice.userId } })).toBe(0);
    expect((await api(alice).get("/assistant/conversations")).status).toBe(200);
  });

  it("validates input and requires sign-in", async () => {
    expect((await ask(alice, { content: "" })).status).toBe(422);
    expect((await ask(alice, { content: "x".repeat(2001) })).status).toBe(422);
    expect((await ask(alice, { content: "hi", extra: 1 })).status).toBe(422);
    expect((await ctx.http.post("/api/v1/assistant/messages").send({ content: "hi" })).status).toBe(401);
  });

  it("deletes conversations after the retention period", async () => {
    const id = (await ask(alice, { content: "old question" })).body.data.conversationId;
    await ctx.prisma.$executeRaw`UPDATE ai_conversations SET updated_at = now() - interval '31 days' WHERE id = ${id}::uuid`;
    await ctx.app.get(RetentionService).run();
    expect(await ctx.prisma.aiConversation.count({ where: { id } })).toBe(0);
  });
});

describe("secret redaction", () => {
  it("leaves ordinary text exactly as typed", () => {
    const text = "Hi! What's the fee to send 0.5 ETH to 0x52908400098527886E0F7030069857D2E4169EE7, and why, exactly, does it change?";
    expect(redactSecrets(text)).toEqual({ text, removed: [] });
  });

  it("removes numbered and punctuated recovery phrases", () => {
    const numbered = PHRASE.split(" ").map((w, i) => `${i + 1}. ${w}`).join("\n");
    expect(redactSecrets(`here:\n${numbered}\nthanks`).text).toBe("here:\n1. [recovery phrase removed]\nthanks");
    expect(redactSecrets(PHRASE.toUpperCase().replaceAll(" ", ", ")).removed).toEqual(["recovery_phrase"]);
  });
});
