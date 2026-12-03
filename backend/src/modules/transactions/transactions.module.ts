import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { Client, CurrentUser, IdempotencyHeader, type AuthUser, type ClientInfo } from "../../common/http.js";
import { zPageQuery } from "../../common/pagination.js";
import { ApiZBody, ApiZQuery, idempotencyKey, zDecimalString, ZBody, ZQuery } from "../../common/zod.js";
import { IdempotencyService } from "../../infra/idempotency.service.js";
import { CopilotModule } from "../copilot/copilot.module.js";
import { PaymentsCoreModule } from "../payments/payments-core.module.js";
import { WalletsModule } from "../wallets/wallets.module.js";
import { TransactionsService } from "./transactions.service.js";
import { TxMonitorService } from "./tx-monitor.service.js";

const PrepareBody = z.strictObject({
  accountId: z.uuid(),
  networkId: z.string().max(40).optional(),
  assetId: z.uuid().optional(),
  to: z.string().trim().min(2).max(64).optional(),
  amount: zDecimalString.optional(),
  feeSpeed: z.enum(["slow", "standard", "fast"]).default("standard"),
  note: z.string().trim().max(140).optional(),
  paymentRequestId: z.uuid().optional(),
  recurringExecutionId: z.uuid().optional(),
});
const PrepareCallBody = z.strictObject({
  accountId: z.uuid(),
  networkId: z.string().max(40),
  to: z.string().trim().min(2).max(64),
  data: z.string().regex(/^0x([0-9a-fA-F]{2})*$/, "must be 0x-prefixed hex").max(131_074),
  valueBase: z.string().regex(/^\d{1,78}$/, "must be an integer in base units").default("0"),
  feeSpeed: z.enum(["slow", "standard", "fast"]).default("standard"),
  origin: z.string().trim().max(200).optional(),
});
const SubmitBody = z.strictObject({
  intentId: z.uuid(),
  signedTransaction: z.string().min(10).max(262_144).optional(),
  txHash: z.string().min(10).max(100).optional(),
});
const ListQuery = zPageQuery.extend({
  walletId: z.uuid().optional(),
  accountId: z.uuid().optional(),
  networkId: z.string().max(40).optional(),
  status: z.enum(["SUBMITTED", "PENDING", "CONFIRMED", "FAILED", "DROPPED"]).optional(),
  direction: z.enum(["OUT", "IN", "SELF", "SWAP", "APPROVAL", "CONTRACT"]).optional(),
});

const uuid = new ParseUUIDPipe({ version: "4" });

@ApiTags("transactions")
@ApiCookieAuth()
@Controller("transactions")
class TransactionsController {
  constructor(
    private readonly txs: TransactionsService,
    private readonly monitor: TxMonitorService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @ApiZQuery(ListQuery)
  list(@CurrentUser() user: AuthUser, @ZQuery(ListQuery) q: z.infer<typeof ListQuery>) {
    return this.txs.list(user.id, q);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.txs.get(user.id, id);
  }

  @Post(":id/refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Re-check this transaction against the chain now" })
  async refresh(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    await this.txs.get(user.id, id);
    await this.monitor.checkOne(id);
    return this.txs.get(user.id, id);
  }

  @Post("prepare-call")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Price and analyse a connected app's contract call (EVM); returns an UNSIGNED transaction",
    description: "Used for WalletConnect eth_sendTransaction. Same intent, verification and broadcast rules as transfers; mainnet stays blocked.",
  })
  @ApiZBody(PrepareCallBody)
  prepareCall(@CurrentUser() user: AuthUser, @ZBody(PrepareCallBody) body: z.infer<typeof PrepareCallBody>, @Client() client: ClientInfo) {
    return this.txs.prepareCall(user.id, body, client);
  }

  @Post("prepare")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: "Validate, price and analyse a transfer; returns an UNSIGNED transaction",
    description: "Checks network, address (or @username), asset, balance and fees from live chain data. The intent expires (EVM 10 min, Solana 60 s).",
  })
  @ApiZBody(PrepareBody)
  prepare(@CurrentUser() user: AuthUser, @ZBody(PrepareBody) body: z.infer<typeof PrepareBody>, @Client() client: ClientInfo) {
    return this.txs.prepare(user.id, body, client);
  }

  @Post("submit")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiHeader({ name: "Idempotency-Key", required: false, description: "Retry-safe submission key (recommended)" })
  @ApiOperation({
    summary: "Submit a signed transaction (or the hash of a wallet-broadcast one) for a prepared intent",
    description: "The signed payload must match the reviewed intent and be signed by the account. Status starts pending; it becomes confirmed only from chain data.",
  })
  @ApiZBody(SubmitBody)
  submit(
    @CurrentUser() user: AuthUser,
    @ZBody(SubmitBody) body: z.infer<typeof SubmitBody>,
    @IdempotencyHeader() key: string | undefined,
    @Client() client: ClientInfo,
  ) {
    const k = idempotencyKey(key);
    return this.idempotency.run(user.id, "POST /transactions/submit", k, body, () => this.txs.submit(user.id, body, client));
  }
}

@Module({
  imports: [WalletsModule, CopilotModule, PaymentsCoreModule],
  controllers: [TransactionsController],
  providers: [TransactionsService, TxMonitorService],
  exports: [TransactionsService, TxMonitorService],
})
export class TransactionsModule {}
