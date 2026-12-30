import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { AppError, ErrorCode, notFound } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { ENV, type Env } from "../../config/env.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { CURRENCIES, type Currency } from "../market/market.module.js";
import { PortfolioService } from "../portfolio/portfolio.module.js";
import { AI_PROVIDER, AiUnavailableError, type AiProvider, type AiTurn } from "./ai-provider.js";
import { ASSISTANT_SYSTEM_PROMPT } from "./assistant.prompt.js";
import { redactSecrets } from "./redact.js";

/** Turns of history sent with each question (older ones stay stored but aren't re-sent). */
const HISTORY_TURNS = 12;

@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly portfolio: PortfolioService,
    private readonly audit: AuditService,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async status(userId: string) {
    return {
      available: this.provider.configured,
      provider: this.provider.configured ? this.provider.name : null,
      model: this.provider.model,
      dailyLimit: this.env.AI_DAILY_MESSAGE_LIMIT,
      usedToday: await this.usedToday(userId),
      historyDays: this.env.AI_HISTORY_DAYS,
    };
  }

  conversations(userId: string) {
    return this.prisma.aiConversation.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 50, select: { id: true, title: true, createdAt: true, updatedAt: true } });
  }

  async conversation(userId: string, id: string) {
    const c = await this.prisma.aiConversation.findFirst({ where: { id, userId }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    if (!c) throw notFound("Conversation");
    return { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, messages: c.messages.map(present) };
  }

  async deleteConversation(userId: string, id: string, client: ClientInfo) {
    const r = await this.prisma.aiConversation.deleteMany({ where: { id, userId } });
    if (!r.count) throw notFound("Conversation");
    await this.audit.record({ actorUserId: userId, action: "assistant.conversation.delete", targetType: "ai_conversation", targetId: id, client });
    return { deleted: true };
  }

  async deleteAll(userId: string, client: ClientInfo) {
    const r = await this.prisma.aiConversation.deleteMany({ where: { userId } });
    await this.audit.record({ actorUserId: userId, action: "assistant.history.delete", targetType: "user", targetId: userId, metadata: { conversations: r.count }, client });
    return { deleted: r.count };
  }

  /**
   * Stores the question (with secrets removed), asks the provider and stores its answer. If the
   * provider is missing or fails, the error says so and no answer is stored: nothing is made up.
   */
  async ask(userId: string, input: { conversationId?: string; content: string; shareAccountData: boolean }) {
    if (!this.provider.configured) throw unavailable("NOT_CONFIGURED", "The PAYZEN AI assistant isn't set up on this server.");
    if ((await this.usedToday(userId)) >= this.env.AI_DAILY_MESSAGE_LIMIT)
      throw new AppError(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.RATE_LIMITED, `You've reached today's limit of ${this.env.AI_DAILY_MESSAGE_LIMIT} questions. It resets within 24 hours.`);

    const { text, removed } = redactSecrets(input.content);
    const conversation = input.conversationId
      ? await this.prisma.aiConversation.findFirst({ where: { id: input.conversationId, userId } })
      : await this.prisma.aiConversation.create({ data: { userId, title: title(text) } });
    if (!conversation) throw notFound("Conversation");

    const history = await this.prisma.aiMessage.findMany({ where: { conversationId: conversation.id, role: { in: ["USER", "ASSISTANT"] } }, orderBy: { createdAt: "desc" }, take: HISTORY_TURNS });
    const question = await this.prisma.aiMessage.create({ data: { conversationId: conversation.id, userId, role: "USER", content: text, redacted: removed } });
    await this.prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });

    const context = input.shareAccountData ? await this.accountData(userId) : null;
    const turns: AiTurn[] = [
      ...history.reverse().map((m) => ({ role: m.role === "USER" ? ("user" as const) : ("assistant" as const), content: m.content })),
      { role: "user", content: context ? `<account_data>\n${context}\n</account_data>\n\n${text}` : text },
    ];

    let reply;
    try {
      reply = await this.provider.reply({ system: ASSISTANT_SYSTEM_PROMPT, turns });
    } catch (err) {
      if (err instanceof AiUnavailableError) throw unavailable(err.reason, err.message, { conversationId: conversation.id, question: present(question) });
      throw err;
    }
    const answer = await this.prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        userId,
        role: reply.kind === "answer" ? "ASSISTANT" : "NOTICE",
        content: reply.kind === "answer" ? reply.text : "The assistant can't help with that request.",
        provider: reply.provider,
        model: reply.model,
      },
    });
    return { conversationId: conversation.id, question: present(question), answer: present(answer), removed };
  }

  /** What the assistant may see when the user opts in: totals and holdings, no addresses or keys. */
  private async accountData(userId: string) {
    const settings = await this.prisma.userSettings.findUnique({ where: { userId }, select: { currency: true } });
    const currency: Currency = (CURRENCIES as readonly string[]).includes(settings?.currency ?? "") ? (settings!.currency as Currency) : "USD";
    const s = await this.portfolio.summary(userId, currency);
    const lines = [
      `Display currency: ${currency}`,
      `Connected-wallet total: ${s.total} ${currency}${s.partial ? " (partial: some holdings have no price)" : ""}`,
      `24h change: ${s.change24h.value} ${currency}${s.change24h.pct ? ` (${s.change24h.pct}%)` : ""}`,
      "Holdings (symbol, network, amount, value):",
      ...s.holdings
        .filter((h) => h.balance && h.balance.base !== "0")
        .slice(0, 40)
        .map((h) => `- ${clean(h.symbol)}, ${clean(h.networkId)}${h.isTestnet ? " (testnet)" : ""}, ${h.balance!.formatted}, ${h.value ? `${h.value} ${currency}` : `no value (${h.valueUnavailableReason})`}`),
    ];
    return lines.join("\n");
  }

  private usedToday(userId: string) {
    return this.prisma.aiMessage.count({ where: { userId, role: "USER", createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  }
}

/** Symbols and names come from token contracts anyone can deploy: keep them to plain characters. */
const clean = (s: string) => s.replace(/[^\p{L}\p{N} ._\-$]/gu, "").slice(0, 40);

const title = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t || "New conversation";
};

function present(m: { id: string; role: string; content: string; provider?: string | null; model?: string | null; redacted?: string[]; createdAt: Date }) {
  return { id: m.id, role: m.role.toLowerCase(), content: m.content, provider: m.provider ?? null, model: m.model ?? null, removed: m.redacted ?? [], createdAt: m.createdAt };
}

function unavailable(reason: AiUnavailableError["reason"], message: string, details?: unknown) {
  const status = reason === "RATE_LIMITED" ? HttpStatus.TOO_MANY_REQUESTS : reason === "NOT_CONFIGURED" ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_GATEWAY;
  return new AppError(status, ErrorCode.AI_UNAVAILABLE, message, { reason, ...(details as object) });
}
