import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { CURRENCIES, type Currency } from "../../common/currencies.js";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, ApiZQuery, ZBody, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { ENTRY_TYPES } from "./ledger.js";
import { HISTORY_RANGES, ManualPortfolioService } from "./manual-portfolio.service.js";

/** Exact decimal strings only (never JSON numbers): up to 24 integer and 18 fractional digits. */
const quantity = z.string().trim().regex(/^\d{1,24}(\.\d{1,18})?$/, "must be a positive decimal number");
const signedQuantity = z.string().trim().regex(/^-?\d{1,24}(\.\d{1,18})?$/, "must be a decimal number");
const price = z.string().trim().regex(/^\d{1,24}(\.\d{1,18})?$/, "must be a decimal number");
/** One line of plain text: no markup, no control characters. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // eslint-disable-next-line no-control-regex
    .regex(/^[^<>\u0000-\u001f]*$/, "contains characters that aren't allowed");
const date = z.coerce.date().refine((d) => d.getFullYear() >= 2009, "must be 2009 or later");

const CreateHolding = z
  .strictObject({
    kind: z.enum(["CRYPTO", "FIAT"]),
    marketId: z.string().max(60).nullable().optional(),
    symbol: z.string().trim().regex(/^[A-Za-z0-9.]{1,12}$/, "1–12 letters or digits").optional(),
    name: text(60).optional(),
    currency: z.enum(CURRENCIES).optional(),
    network: text(40).nullable().optional(),
    quantity,
    averagePrice: price.nullable().optional(),
    costCurrency: z.enum(CURRENCIES).optional(),
    acquiredAt: date.nullable().optional(),
    notes: z.string().trim().max(500).regex(/^[^<>]*$/, "can't contain < or >").nullable().optional(),
  })
  .refine((b) => b.quantity.replace(/[0.]/g, "") !== "", { message: "Quantity must be greater than zero", path: ["quantity"] });

const UpdateHolding = z.strictObject({ name: text(60).optional(), network: text(40).nullable().optional(), notes: z.string().trim().max(500).regex(/^[^<>]*$/).nullable().optional() });

const EntryBody = z
  .strictObject({
    type: z.enum(ENTRY_TYPES),
    quantity: signedQuantity,
    unitPrice: price.nullable().optional(),
    fee: price.nullable().optional(),
    occurredAt: date,
    note: z.string().trim().max(200).regex(/^[^<>]*$/).nullable().optional(),
  })
  .refine((b) => b.type === "ADJUSTMENT" || !b.quantity.startsWith("-"), { message: "Only adjustments can be negative", path: ["quantity"] });

const VoidBody = z.strictObject({ reason: text(200) });
const CurrencyQuery = z.object({ currency: z.enum(CURRENCIES).optional() });
const HistoryQuery = CurrencyQuery.extend({ range: z.enum(HISTORY_RANGES).default("1M") });
const ListQuery = z.object({ archived: z.enum(["true", "false"]).optional() });

const uuid = new ParseUUIDPipe({ version: "4" });

/** Manual entries are limited per user: generous for real use, low enough to stop flooding. */
const WRITE_LIMIT = { default: { limit: 60, ttl: 60_000 } };

@ApiTags("portfolio")
@ApiCookieAuth()
@Controller("portfolio")
export class ManualPortfolioController {
  constructor(
    private readonly manual: ManualPortfolioService,
    private readonly prisma: PrismaService,
  ) {}

  /** The query currency, else the user's display currency, else USD. */
  private async currency(userId: string, q?: Currency): Promise<Currency> {
    if (q) return q;
    const s = await this.prisma.userSettings.findUnique({ where: { userId }, select: { currency: true } });
    return ((CURRENCIES as readonly string[]).includes(s?.currency ?? "") ? s!.currency : "USD") as Currency;
  }

  @Get("catalogue")
  @ApiOperation({ summary: "Coins that can be tracked with a live price (custom assets are also allowed, unpriced)" })
  catalogue() {
    return this.manual.catalogue();
  }

  @Get("overview")
  @ApiOperation({ summary: "My Portfolio: manual holdings and connected-wallet balances, valued with provenance; gaps reported, never estimated" })
  @ApiZQuery(CurrencyQuery)
  async overview(@CurrentUser() user: AuthUser, @ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    return this.manual.overview(user.id, await this.currency(user.id, q.currency));
  }

  @Get("value-history")
  @ApiOperation({ summary: "Recorded My Portfolio values (hourly, then daily). Nothing before tracking began is reconstructed." })
  @ApiZQuery(HistoryQuery)
  async valueHistory(@CurrentUser() user: AuthUser, @ZQuery(HistoryQuery) q: z.infer<typeof HistoryQuery>) {
    return this.manual.history(user.id, await this.currency(user.id, q.currency), q.range);
  }

  @Get("holdings")
  @ApiZQuery(ListQuery)
  holdings(@CurrentUser() user: AuthUser, @ZQuery(ListQuery) q: z.infer<typeof ListQuery>) {
    return this.manual.listHoldings(user.id, q.archived === "true");
  }

  @Post("holdings")
  @Throttle(WRITE_LIMIT)
  @ApiOperation({ summary: "Track an asset or a cash balance by hand. Records its opening entry." })
  @ApiZBody(CreateHolding)
  async create(@CurrentUser() user: AuthUser, @ZBody(CreateHolding) body: z.infer<typeof CreateHolding>, @Client() client: ClientInfo) {
    return this.manual.createHolding(user.id, body, await this.currency(user.id), client);
  }

  @Get("holdings/:id")
  holding(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.manual.holding(user.id, id);
  }

  @Patch("holdings/:id")
  @Throttle(WRITE_LIMIT)
  @ApiOperation({ summary: "Rename, relabel or annotate. Quantities change only through entries." })
  @ApiZBody(UpdateHolding)
  update(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(UpdateHolding) body: z.infer<typeof UpdateHolding>, @Client() client: ClientInfo) {
    return this.manual.updateHolding(user.id, id, body, client);
  }

  @Delete("holdings/:id")
  @HttpCode(200)
  @ApiOperation({ summary: "Archive (hide) a holding. Its entries are kept." })
  async archive(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.manual.archiveHolding(user.id, id, await this.currency(user.id), client);
  }

  @Post("holdings/:id/entries")
  @Throttle(WRITE_LIMIT)
  @ApiOperation({ summary: "Record a buy, sell, deposit, withdrawal, transfer or adjustment" })
  @ApiZBody(EntryBody)
  async addEntry(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(EntryBody) body: z.infer<typeof EntryBody>, @Client() client: ClientInfo) {
    return this.manual.addEntry(user.id, id, body, await this.currency(user.id), client);
  }

  @Post("entries/:id/correct")
  @Throttle(WRITE_LIMIT)
  @ApiOperation({ summary: "Replace an entry with a corrected one. The original stays in the log, marked corrected." })
  @ApiZBody(EntryBody)
  async correct(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(EntryBody) body: z.infer<typeof EntryBody>, @Client() client: ClientInfo) {
    return this.manual.correctEntry(user.id, id, body, await this.currency(user.id), client);
  }

  @Post("entries/:id/void")
  @Throttle(WRITE_LIMIT)
  @ApiOperation({ summary: "Withdraw an entry from the totals, with a reason. It stays in the log." })
  @ApiZBody(VoidBody)
  async void(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(VoidBody) body: z.infer<typeof VoidBody>, @Client() client: ClientInfo) {
    return this.manual.voidEntry(user.id, id, body.reason, await this.currency(user.id), client);
  }

  @Get("activity")
  @ApiOperation({ summary: "Every manual entry, newest first, including corrected and voided ones" })
  activity(@CurrentUser() user: AuthUser) {
    return this.manual.activity(user.id, 100);
  }
}
