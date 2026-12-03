import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { fromBaseUnits, toBaseUnits } from "../../common/amounts.js";
import { randomToken, reference } from "../../common/crypto.js";
import { conflict, ErrorCode, forbidden, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { afterCursor, decodeCursor, toPage } from "../../common/pagination.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { BlockchainNetwork, PaymentRequest, SupportedAsset } from "../../generated/prisma/client.js";
import type { PaymentRequestStatus, RecurringFrequency } from "../../generated/prisma/enums.js";
import { ChainsService } from "../chains/chains.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { displayAddress, WalletsService } from "../wallets/wallets.service.js";
import { IdentityService } from "./identity.service.js";
import { paymentUri } from "./payment-uri.js";

type RequestRow = PaymentRequest & {
  network: BlockchainNetwork;
  asset: SupportedAsset;
  requester: { profile: { username: string | null; displayName: string } | null };
  payer: { profile: { username: string | null; displayName: string } | null } | null;
  transactions?: { id: string; status: string; hash: string }[];
};

/**
 * Payments: requests, links, address book and recurring schedules.
 * A request or link is an ASK for money, never proof of payment. A request
 * becomes PAID only when a matching, verified transaction confirms on-chain
 * (TxMonitorService).
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly wallets: WalletsService,
    private readonly identity: IdentityService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async networkAsset(networkId: string, assetId: string) {
    const network = await this.chains.transactableNetwork(networkId);
    const asset = await this.chains.getAsset(network.id, assetId);
    return { network, asset };
  }

  /** Resolves one of the user's own accounts as the receiving address for a network. */
  private async receiveAddress(userId: string, accountId: string, network: BlockchainNetwork) {
    const acc = await this.wallets.ownedAccount(userId, accountId);
    if (acc.family !== network.family) throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `This account can't receive on ${network.name}`);
    if (acc.wallet.kind === "WATCH_ONLY") throw unprocessable(ErrorCode.VALIDATION_FAILED, "Use a wallet you control to receive payments");
    return acc.address;
  }

  // ── Requests ─────────────────────────────────────────────────────────────

  async createRequest(
    userId: string,
    input: { networkId: string; assetId: string; amount: string; receiveAccountId: string; payerUsername?: string; note?: string; expiresInHours: number },
    idempotencyKey: string | undefined,
    client: ClientInfo,
  ) {
    if (idempotencyKey) {
      const existing = await this.prisma.paymentRequest.findUnique({ where: { requesterId_idempotencyKey: { requesterId: userId, idempotencyKey } } });
      if (existing) return this.getRequest(userId, existing.id);
    }
    const { network, asset } = await this.networkAsset(input.networkId, input.assetId);
    const amountBase = toBaseUnits(input.amount, asset.decimals);
    if (amountBase <= 0n) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be greater than zero");
    const receive = await this.receiveAddress(userId, input.receiveAccountId, network);
    let payerId: string | null = null;
    if (input.payerUsername) {
      const payer = await this.identity.resolve(input.payerUsername);
      if (payer.userId === userId) throw unprocessable(ErrorCode.VALIDATION_FAILED, "You can't request money from yourself");
      payerId = payer.userId;
    }
    let row: PaymentRequest;
    try {
      row = await this.prisma.paymentRequest.create({
        data: {
          reference: reference("PZ"),
          requesterId: userId,
          payerId,
          networkId: network.id,
          assetId: asset.id,
          amountBase: amountBase.toString(),
          receiveAddress: receive,
          note: input.note,
          idempotencyKey: idempotencyKey ?? null,
          expiresAt: new Date(Date.now() + input.expiresInHours * 3_600_000),
        },
      });
    } catch (err) {
      // Concurrent duplicate with the same key: return the winner.
      if ((err as { code?: string }).code === "P2002" && idempotencyKey) {
        const winner = await this.prisma.paymentRequest.findUniqueOrThrow({ where: { requesterId_idempotencyKey: { requesterId: userId, idempotencyKey } } });
        return this.getRequest(userId, winner.id);
      }
      throw err;
    }
    if (payerId) {
      const me = await this.prisma.userProfile.findUnique({ where: { userId } });
      await this.notifications.notify(payerId, {
        kind: "PAYMENT",
        title: "New payment request",
        body: `${me?.displayName ?? "A PAYZEN user"} requested ${fromBaseUnits(amountBase, asset.decimals)} ${asset.symbol} on ${network.name}.`,
        data: { paymentRequestId: row.id },
      });
    }
    await this.audit.record({ actorUserId: userId, action: "payment.request.create", targetType: "payment_request", targetId: row.id, client });
    return this.getRequest(userId, row.id);
  }

  private requestInclude = {
    network: true,
    asset: true,
    requester: { select: { profile: { select: { username: true, displayName: true } } } },
    payer: { select: { profile: { select: { username: true, displayName: true } } } },
    transactions: { select: { id: true, status: true, hash: true }, where: { direction: "OUT" as const } },
  };

  async getRequest(userId: string, id: string) {
    const r = await this.prisma.paymentRequest.findUnique({ where: { id }, include: this.requestInclude });
    if (!r || (r.requesterId !== userId && r.payerId !== userId)) throw notFound("Payment request");
    return this.presentRequest(r as RequestRow, userId);
  }

  async listRequests(userId: string, q: { limit: number; cursor?: string; direction?: "incoming" | "outgoing"; status?: PaymentRequestStatus }) {
    const who = q.direction === "incoming" ? { payerId: userId } : q.direction === "outgoing" ? { requesterId: userId } : { OR: [{ payerId: userId }, { requesterId: userId }] };
    const rows = await this.prisma.paymentRequest.findMany({
      where: { AND: [who, q.status ? { status: q.status } : {}, afterCursor("createdAt", decodeCursor(q.cursor))] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
      include: this.requestInclude,
    });
    return toPage(rows, q.limit, (r) => r.createdAt, (r) => this.presentRequest(r as RequestRow, userId));
  }

  async decline(userId: string, id: string) {
    return this.transition(userId, id, "payer", "DECLINED");
  }
  async cancel(userId: string, id: string) {
    return this.transition(userId, id, "requester", "CANCELLED");
  }

  private async transition(userId: string, id: string, role: "payer" | "requester", status: PaymentRequestStatus) {
    const r = await this.prisma.paymentRequest.findUnique({ where: { id } });
    if (!r || (r.requesterId !== userId && r.payerId !== userId)) throw notFound("Payment request");
    if ((role === "payer" ? r.payerId : r.requesterId) !== userId) throw forbidden();
    const res = await this.prisma.paymentRequest.updateMany({ where: { id, status: "OPEN" }, data: { status } });
    if (!res.count) throw unprocessable(ErrorCode.PAYMENT_REQUEST_CLOSED, "This request is no longer open");
    const other = role === "payer" ? r.requesterId : r.payerId;
    if (other)
      await this.notifications.notify(other, {
        kind: "PAYMENT",
        title: status === "DECLINED" ? "Payment request declined" : "Payment request cancelled",
        body: `Request ${r.reference} was ${status === "DECLINED" ? "declined" : "cancelled"}.`,
        data: { paymentRequestId: r.id },
      });
    return this.getRequest(userId, id);
  }

  private presentRequest(r: RequestRow, userId: string) {
    const amount = BigInt(r.amountBase.toFixed());
    const status = r.status === "OPEN" && r.expiresAt <= new Date() ? "EXPIRED" : r.status;
    return {
      id: r.id,
      reference: r.reference,
      direction: r.requesterId === userId ? "outgoing" : "incoming",
      status: status.toLowerCase(),
      network: { id: r.network.id, name: r.network.name, isTestnet: r.network.isTestnet },
      asset: { id: r.asset.id, symbol: r.asset.symbol, decimals: r.asset.decimals },
      amount: { base: amount.toString(), formatted: fromBaseUnits(amount, r.asset.decimals) },
      receiveAddress: displayAddress(r.network.family, r.receiveAddress),
      requester: { username: r.requester.profile?.username ?? null, displayName: r.requester.profile?.displayName ?? "" },
      payer: r.payer ? { username: r.payer.profile?.username ?? null, displayName: r.payer.profile?.displayName ?? "" } : null,
      note: r.note,
      qr: { uri: paymentUri(r.network, r.asset, r.receiveAddress, amount, { label: "PAYZEN", message: r.reference }) },
      transactions: r.transactions ?? [],
      paidAt: r.paidAt,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
    };
  }

  /** Scheduled: mark open requests past expiry as EXPIRED. */
  async expireRequests() {
    const r = await this.prisma.paymentRequest.updateMany({ where: { status: "OPEN", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
    return r.count;
  }

  // ── Links ────────────────────────────────────────────────────────────────

  async createLink(userId: string, input: { label: string; networkId: string; assetId: string; amount?: string; receiveAccountId: string }, client: ClientInfo) {
    const { network, asset } = await this.networkAsset(input.networkId, input.assetId);
    const amountBase = input.amount ? toBaseUnits(input.amount, asset.decimals) : null;
    if (amountBase !== null && amountBase <= 0n) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be greater than zero");
    const receive = await this.receiveAddress(userId, input.receiveAccountId, network);
    const link = await this.prisma.paymentLink.create({
      data: { userId, slug: randomToken(12), label: input.label, networkId: network.id, assetId: asset.id, amountBase: amountBase?.toString() ?? null, receiveAddress: receive },
    });
    await this.audit.record({ actorUserId: userId, action: "payment.link.create", targetType: "payment_link", targetId: link.id, client });
    return this.getLink(userId, link.id);
  }

  async listLinks(userId: string) {
    const rows = await this.prisma.paymentLink.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, include: { user: { include: { profile: true } } } });
    return Promise.all(rows.map((l) => this.presentLink(l)));
  }

  async getLink(userId: string, id: string) {
    const l = await this.prisma.paymentLink.findFirst({ where: { id, userId }, include: { user: { include: { profile: true } } } });
    if (!l) throw notFound("Payment link");
    return this.presentLink(l);
  }

  async setLinkActive(userId: string, id: string, active: boolean) {
    const r = await this.prisma.paymentLink.updateMany({ where: { id, userId }, data: { active } });
    if (!r.count) throw notFound("Payment link");
    return this.getLink(userId, id);
  }

  /** Public view of a link (no auth). Exposes only what a payer needs. */
  async publicLink(slug: string) {
    if (!/^[A-Za-z0-9_-]{16}$/.test(slug)) throw notFound("Payment link");
    const l = await this.prisma.paymentLink.findUnique({ where: { slug }, include: { user: { include: { profile: true } } } });
    if (!l || !l.active || l.user.status !== "ACTIVE") throw notFound("Payment link");
    await this.prisma.paymentLink.update({ where: { id: l.id }, data: { views: { increment: 1 } } });
    const p = await this.presentLink(l);
    return { label: p.label, recipient: p.recipient, network: p.network, asset: p.asset, amount: p.amount, receiveAddress: p.receiveAddress, qr: p.qr, notice: "This is a request for payment, not a receipt. Check the address in your wallet before sending." };
  }

  private async presentLink(l: { id: string; slug: string; label: string; networkId: string; assetId: string; amountBase: { toFixed(): string } | null; receiveAddress: string; active: boolean; views: number; createdAt: Date; user: { profile: { username: string | null; displayName: string } | null } }) {
    const network = await this.prisma.blockchainNetwork.findUniqueOrThrow({ where: { id: l.networkId } });
    const asset = await this.prisma.supportedAsset.findUniqueOrThrow({ where: { id: l.assetId } });
    const amount = l.amountBase ? BigInt(l.amountBase.toFixed()) : null;
    return {
      id: l.id,
      label: l.label,
      url: `${this.env.APP_BASE_URL}/pay/${l.slug}`,
      active: l.active,
      views: l.views,
      recipient: { username: l.user.profile?.username ?? null, displayName: l.user.profile?.displayName ?? "" },
      network: { id: network.id, name: network.name, isTestnet: network.isTestnet },
      asset: { id: asset.id, symbol: asset.symbol, decimals: asset.decimals },
      amount: amount !== null ? { base: amount.toString(), formatted: fromBaseUnits(amount, asset.decimals) } : null,
      receiveAddress: displayAddress(network.family, l.receiveAddress),
      qr: { uri: paymentUri(network, asset, l.receiveAddress, amount, { label: l.label }) },
      createdAt: l.createdAt,
    };
  }

  // ── Address book ─────────────────────────────────────────────────────────

  async listRecipients(userId: string) {
    const rows = await this.prisma.paymentRecipient.findMany({ where: { userId }, orderBy: [{ favorite: "desc" }, { name: "asc" }] });
    return rows.map((r) => ({ id: r.id, name: r.name, username: r.username, family: r.family.toLowerCase(), address: displayAddress(r.family, r.address), favorite: r.favorite, lastPaidAt: r.lastPaidAt, createdAt: r.createdAt }));
  }

  async addRecipient(userId: string, input: { name: string; family: "EVM" | "SOLANA" | "TRON"; address?: string; username?: string; favorite?: boolean }) {
    let address = input.address;
    let username: string | null = null;
    if (input.username) {
      const r = await this.identity.addressFor(input.username, input.family);
      address = r.address;
      username = r.username;
    }
    if (!address) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Provide an address or a @username");
    const canonical = this.chains.normaliseAddress(input.family, address);
    try {
      await this.prisma.paymentRecipient.create({ data: { userId, name: input.name, username, family: input.family, address: canonical, favorite: input.favorite ?? false } });
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") throw conflict(ErrorCode.CONFLICT, "This address is already in your contacts");
      throw err;
    }
    return this.listRecipients(userId);
  }

  async updateRecipient(userId: string, id: string, patch: { name?: string; favorite?: boolean }) {
    const r = await this.prisma.paymentRecipient.updateMany({ where: { id, userId }, data: patch });
    if (!r.count) throw notFound("Contact");
    return this.listRecipients(userId);
  }

  async removeRecipient(userId: string, id: string) {
    const r = await this.prisma.paymentRecipient.deleteMany({ where: { id, userId } });
    if (!r.count) throw notFound("Contact");
    return { removed: true };
  }

  // ── Recurring (non-custodial: every run needs the user's signature) ───────

  async createRecurring(
    userId: string,
    input: { label: string; accountId: string; networkId: string; assetId: string; to: string; amount: string; frequency: RecurringFrequency; startAt: Date },
    client: ClientInfo,
  ) {
    const { network, asset } = await this.networkAsset(input.networkId, input.assetId);
    const acc = await this.wallets.ownedAccount(userId, input.accountId);
    if (acc.family !== network.family) throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `This account can't send on ${network.name}`);
    let to: string;
    let name: string | null = null;
    if (input.to.startsWith("@")) {
      const r = await this.identity.addressFor(input.to, network.family);
      to = r.address;
      name = r.label;
    } else to = this.chains.normaliseAddress(network.family, input.to, "recipient address");
    const amountBase = toBaseUnits(input.amount, asset.decimals);
    if (amountBase <= 0n) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be greater than zero");
    if (input.startAt.getTime() < Date.now() - 60_000) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Start date must be in the future");
    const rule = await this.prisma.recurringPaymentRule.create({
      data: { userId, label: input.label, accountId: acc.id, networkId: network.id, assetId: asset.id, recipientAddress: to, recipientName: name, amountBase: amountBase.toString(), frequency: input.frequency, nextRunAt: input.startAt },
    });
    await this.audit.record({ actorUserId: userId, action: "payment.recurring.create", targetType: "recurring_rule", targetId: rule.id, client });
    return this.getRecurring(userId, rule.id);
  }

  async listRecurring(userId: string) {
    const rows = await this.prisma.recurringPaymentRule.findMany({ where: { userId, cancelledAt: null }, orderBy: { nextRunAt: "asc" }, include: { executions: { orderBy: { scheduledFor: "desc" }, take: 5 } } });
    return Promise.all(rows.map((r) => this.presentRecurring(r)));
  }

  async getRecurring(userId: string, id: string) {
    const r = await this.prisma.recurringPaymentRule.findFirst({ where: { id, userId }, include: { executions: { orderBy: { scheduledFor: "desc" }, take: 20 } } });
    if (!r) throw notFound("Scheduled payment");
    return this.presentRecurring(r);
  }

  async updateRecurring(userId: string, id: string, patch: { active?: boolean; label?: string }) {
    const r = await this.prisma.recurringPaymentRule.updateMany({ where: { id, userId, cancelledAt: null }, data: patch });
    if (!r.count) throw notFound("Scheduled payment");
    return this.getRecurring(userId, id);
  }

  async cancelRecurring(userId: string, id: string) {
    const r = await this.prisma.recurringPaymentRule.updateMany({ where: { id, userId, cancelledAt: null }, data: { active: false, cancelledAt: new Date() } });
    if (!r.count) throw notFound("Scheduled payment");
    await this.prisma.recurringPaymentExecution.updateMany({ where: { ruleId: id, status: "AWAITING_APPROVAL" }, data: { status: "SKIPPED" } });
    return { cancelled: true };
  }

  /** Scheduled: for each due rule, create an execution awaiting the user's approval + signature. Never signs. */
  async createDueExecutions(now = new Date()) {
    const due = await this.prisma.recurringPaymentRule.findMany({ where: { active: true, cancelledAt: null, nextRunAt: { lte: now } }, include: { user: true }, take: 100 });
    let created = 0;
    for (const rule of due) {
      const exec = await this.prisma.recurringPaymentExecution
        .create({ data: { ruleId: rule.id, scheduledFor: rule.nextRunAt } })
        .catch((err) => ((err as { code?: string }).code === "P2002" ? null : Promise.reject(err)));
      await this.prisma.recurringPaymentRule.update({ where: { id: rule.id }, data: { nextRunAt: advance(rule.nextRunAt, rule.frequency) } });
      if (exec) {
        created++;
        await this.notifications.notify(rule.userId, {
          kind: "PAYMENT",
          title: "Scheduled payment ready",
          body: `"${rule.label}" is due. Review and approve it in PAYZEN; nothing is sent without your signature.`,
          data: { recurringExecutionId: exec.id, ruleId: rule.id },
        });
      }
    }
    return created;
  }

  private async presentRecurring(r: { id: string; label: string; accountId: string; networkId: string; assetId: string; recipientAddress: string; recipientName: string | null; amountBase: { toFixed(): string }; frequency: RecurringFrequency; nextRunAt: Date; active: boolean; createdAt: Date; executions: { id: string; scheduledFor: Date; status: string; transactionId: string | null }[] }) {
    const network = await this.prisma.blockchainNetwork.findUniqueOrThrow({ where: { id: r.networkId } });
    const asset = await this.prisma.supportedAsset.findUniqueOrThrow({ where: { id: r.assetId } });
    const amount = BigInt(r.amountBase.toFixed());
    return {
      id: r.id,
      label: r.label,
      accountId: r.accountId,
      network: { id: network.id, name: network.name },
      asset: { id: asset.id, symbol: asset.symbol, decimals: asset.decimals },
      recipient: { address: displayAddress(network.family, r.recipientAddress), name: r.recipientName },
      amount: { base: amount.toString(), formatted: fromBaseUnits(amount, asset.decimals) },
      frequency: r.frequency.toLowerCase(),
      nextRunAt: r.nextRunAt,
      active: r.active,
      authorization: "manual_approval" as const,
      executions: r.executions.map((e) => ({ id: e.id, scheduledFor: e.scheduledFor, status: e.status.toLowerCase(), transactionId: e.transactionId })),
      createdAt: r.createdAt,
    };
  }
}

export function advance(d: Date, f: RecurringFrequency): Date {
  const n = new Date(d);
  if (f === "WEEKLY") n.setUTCDate(n.getUTCDate() + 7);
  else if (f === "BIWEEKLY") n.setUTCDate(n.getUTCDate() + 14);
  else {
    const months = f === "MONTHLY" ? 1 : 3;
    const day = n.getUTCDate();
    n.setUTCDate(1);
    n.setUTCMonth(n.getUTCMonth() + months);
    const last = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).getUTCDate();
    n.setUTCDate(Math.min(day, last));
  }
  return n;
}
