import { Controller, Delete, Get, Inject, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { JobsService } from "../../infra/jobs.service.js";
import { Client, CurrentUser, IdempotencyHeader, Public, type AuthUser, type ClientInfo } from "../../common/http.js";
import { zPageQuery } from "../../common/pagination.js";
import { ApiZBody, ApiZQuery, idempotencyKey, zDecimalString, ZBody, ZQuery } from "../../common/zod.js";
import { WalletsModule } from "../wallets/wallets.module.js";
import { IdentityService } from "./identity.service.js";
import { PaymentsCoreModule } from "./payments-core.module.js";
import { PaymentsService } from "./payments.service.js";

const CreateRequest = z.strictObject({
  networkId: z.string().max(40),
  assetId: z.uuid(),
  amount: zDecimalString,
  receiveAccountId: z.uuid(),
  payerUsername: z.string().trim().max(21).optional(),
  note: z.string().trim().max(140).optional(),
  expiresInHours: z.number().int().min(1).max(24 * 30).default(24 * 7),
});
const ListRequests = zPageQuery.extend({
  direction: z.enum(["incoming", "outgoing"]).optional(),
  status: z.enum(["OPEN", "PAID", "EXPIRED", "DECLINED", "CANCELLED"]).optional(),
});
const CreateLink = z.strictObject({
  label: z.string().trim().min(1).max(60),
  networkId: z.string().max(40),
  assetId: z.uuid(),
  amount: zDecimalString.optional(),
  receiveAccountId: z.uuid(),
});
const LinkPatch = z.strictObject({ active: z.boolean() });
const AddRecipient = z.strictObject({
  name: z.string().trim().min(1).max(60),
  family: z.enum(["EVM", "SOLANA", "TRON"]),
  address: z.string().trim().min(26).max(64).optional(),
  username: z.string().trim().max(21).optional(),
  favorite: z.boolean().optional(),
});
const RecipientPatch = z.strictObject({ name: z.string().trim().min(1).max(60).optional(), favorite: z.boolean().optional() });
const CreateRecurring = z.strictObject({
  label: z.string().trim().min(1).max(60),
  accountId: z.uuid(),
  networkId: z.string().max(40),
  assetId: z.uuid(),
  to: z.string().trim().min(2).max(64),
  amount: zDecimalString,
  frequency: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY", "QUARTERLY"]),
  startAt: z.coerce.date(),
});
const RecurringPatch = z.strictObject({ active: z.boolean().optional(), label: z.string().trim().min(1).max(60).optional() });

const uuid = new ParseUUIDPipe({ version: "4" });

@ApiTags("payments")
@ApiCookieAuth()
@Controller("payments")
class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly identity: IdentityService,
  ) {}

  @Get("resolve/:username")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Resolve a PAYZEN @username to its published receiving addresses" })
  async resolve(@Param("username") username: string) {
    const r = await this.identity.resolve(username);
    return { username: r.username, displayName: r.displayName, avatarUrl: r.avatarUrl, avatarPreset: r.avatarPreset, addresses: r.addresses };
  }

  @Get()
  @ApiOperation({ summary: "Payment requests, both directions (alias of GET /payments/requests)" })
  @ApiZQuery(ListRequests)
  list(@CurrentUser() user: AuthUser, @ZQuery(ListRequests) q: z.infer<typeof ListRequests>) {
    return this.payments.listRequests(user.id, q);
  }

  @Get("requests")
  @ApiZQuery(ListRequests)
  requests(@CurrentUser() user: AuthUser, @ZQuery(ListRequests) q: z.infer<typeof ListRequests>) {
    return this.payments.listRequests(user.id, q);
  }

  @Post("requests")
  @ApiHeader({ name: "Idempotency-Key", required: false, description: "Prevents duplicate requests on retry" })
  @ApiOperation({ summary: "Request a payment. A request is not proof that funds were transferred." })
  @ApiZBody(CreateRequest)
  createRequest(@CurrentUser() user: AuthUser, @ZBody(CreateRequest) body: z.infer<typeof CreateRequest>, @IdempotencyHeader() key: string | undefined, @Client() client: ClientInfo) {
    return this.payments.createRequest(user.id, body, idempotencyKey(key), client);
  }

  @Get("requests/:id")
  getRequest(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.getRequest(user.id, id);
  }

  @Post("requests/:id/decline")
  decline(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.decline(user.id, id);
  }

  @Post("requests/:id/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.cancel(user.id, id);
  }

  @Get("links")
  links(@CurrentUser() user: AuthUser) {
    return this.payments.listLinks(user.id);
  }

  @Post("links")
  @ApiZBody(CreateLink)
  createLink(@CurrentUser() user: AuthUser, @ZBody(CreateLink) body: z.infer<typeof CreateLink>, @Client() client: ClientInfo) {
    return this.payments.createLink(user.id, body, client);
  }

  @Patch("links/:id")
  @ApiZBody(LinkPatch)
  patchLink(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(LinkPatch) body: z.infer<typeof LinkPatch>) {
    return this.payments.setLinkActive(user.id, id, body.active);
  }

  @Get("recipients")
  recipients(@CurrentUser() user: AuthUser) {
    return this.payments.listRecipients(user.id);
  }

  @Post("recipients")
  @ApiZBody(AddRecipient)
  addRecipient(@CurrentUser() user: AuthUser, @ZBody(AddRecipient) body: z.infer<typeof AddRecipient>) {
    return this.payments.addRecipient(user.id, body);
  }

  @Patch("recipients/:id")
  @ApiZBody(RecipientPatch)
  patchRecipient(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(RecipientPatch) body: z.infer<typeof RecipientPatch>) {
    return this.payments.updateRecipient(user.id, id, body);
  }

  @Delete("recipients/:id")
  removeRecipient(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.removeRecipient(user.id, id);
  }

  @Get("recurring")
  recurring(@CurrentUser() user: AuthUser) {
    return this.payments.listRecurring(user.id);
  }

  @Post("recurring")
  @ApiOperation({ summary: "Schedule a recurring payment. Each run waits for your approval and signature." })
  @ApiZBody(CreateRecurring)
  createRecurring(@CurrentUser() user: AuthUser, @ZBody(CreateRecurring) body: z.infer<typeof CreateRecurring>, @Client() client: ClientInfo) {
    return this.payments.createRecurring(user.id, body, client);
  }

  @Get("recurring/:id")
  getRecurring(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.getRecurring(user.id, id);
  }

  @Patch("recurring/:id")
  @ApiZBody(RecurringPatch)
  patchRecurring(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(RecurringPatch) body: z.infer<typeof RecurringPatch>) {
    return this.payments.updateRecurring(user.id, id, body);
  }

  @Delete("recurring/:id")
  cancelRecurring(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.payments.cancelRecurring(user.id, id);
  }
}

/** Public payment-link view used by the /pay/:slug page. */
@ApiTags("payments")
@Controller("pay")
class PublicPayController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Get(":slug")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  view(@Param("slug") slug: string) {
    return this.payments.publicLink(slug);
  }
}

/** Minute-level jobs: expire requests, open due recurring executions. */
@Injectable()
class PaymentsJobs implements OnModuleInit {
  constructor(
    private readonly payments: PaymentsService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}
  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.jobs.register("payments");
    const run = async () => {
      await this.payments.expireRequests();
      await this.payments.createDueExecutions();
    };
    this.scheduler.addInterval("payments-jobs", setInterval(() => void this.jobs.run("payments", run), 60_000));
  }
}

@Module({
  imports: [WalletsModule, PaymentsCoreModule],
  controllers: [PaymentsController, PublicPayController],
  providers: [PaymentsService, PaymentsJobs],
  exports: [PaymentsService],
})
export class PaymentsModule {}
