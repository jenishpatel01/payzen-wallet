import { Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, ZBody } from "../../common/zod.js";
import { WalletsService } from "./wallets.service.js";
import { presentAsset } from "../chains/chains.module.js";
import { TokenRegistryService } from "../chains/token-registry.service.js";

const Account = z.strictObject({
  family: z.enum(["EVM", "SOLANA", "TRON"]),
  address: z.string().trim().min(26).max(64),
  label: z.string().trim().max(60).optional(),
});
const CustomToken = z.strictObject({
  accountId: z.uuid(),
  networkId: z.string().trim().min(1).max(40),
  contractAddress: z.string().trim().min(26).max(64),
});
const CreateWallet = z.strictObject({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["SELF_CUSTODY_CREATED", "SELF_CUSTODY_IMPORTED", "EXTERNAL", "HARDWARE", "WATCH_ONLY"]),
  connector: z.string().trim().max(40).optional(),
  tone: z.enum(["emerald", "graphite", "silver"]).optional(),
  backupConfirmed: z.boolean().optional(),
  accounts: z.array(Account).min(1).max(10),
});
const UpdateWallet = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  tone: z.enum(["emerald", "graphite", "silver"]).optional(),
  backupConfirmed: z.boolean().optional(),
});
const Proof = z.strictObject({ challengeId: z.uuid(), signature: z.string().min(64).max(200) });
const TrackAsset = z.strictObject({ accountId: z.uuid(), assetId: z.uuid() });

const uuid = new ParseUUIDPipe({ version: "4" });

@ApiTags("wallets")
@ApiCookieAuth()
@Controller("wallets")
class WalletsController {
  constructor(
    private readonly wallets: WalletsService,
    private readonly tokens: TokenRegistryService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.wallets.list(user.id);
  }

  @Post()
  @ApiOperation({
    summary: "Register a wallet's public addresses",
    description: "Keys are created/imported on the user's device. This endpoint accepts public addresses only and rejects nothing else silently: there is no field for keys or phrases.",
  })
  @ApiZBody(CreateWallet)
  create(@CurrentUser() user: AuthUser, @ZBody(CreateWallet) body: z.infer<typeof CreateWallet>, @Client() client: ClientInfo) {
    return this.wallets.create(user.id, body, client);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.wallets.get(user.id, id);
  }

  @Patch(":id")
  @ApiZBody(UpdateWallet)
  update(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(UpdateWallet) body: z.infer<typeof UpdateWallet>, @Client() client: ClientInfo) {
    return this.wallets.update(user.id, id, body, client);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Remove from PAYZEN (funds stay on-chain; history kept)" })
  remove(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.wallets.remove(user.id, id, client);
  }

  @Post(":id/accounts")
  @ApiZBody(Account)
  addAccount(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(Account) body: z.infer<typeof Account>, @Client() client: ClientInfo) {
    return this.wallets.addAccount(user.id, id, body, client);
  }

  @Post(":id/accounts/:accountId/ownership-challenge")
  @ApiOperation({ summary: "Get a message to sign that proves control of the address" })
  challenge(@CurrentUser() user: AuthUser, @Param("accountId", uuid) accountId: string) {
    return this.wallets.ownershipChallenge(user.id, accountId);
  }

  @Post(":id/accounts/:accountId/ownership-proof")
  @ApiZBody(Proof)
  proof(@CurrentUser() user: AuthUser, @Param("accountId", uuid) accountId: string, @ZBody(Proof) body: z.infer<typeof Proof>, @Client() client: ClientInfo) {
    return this.wallets.proveOwnership(user.id, accountId, body, client);
  }

  @Get(":id/assets")
  async assets(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    const w = await this.wallets.get(user.id, id);
    return w.accounts.flatMap((a) => a.assets.map((x) => ({ ...x, accountId: a.id, address: a.address })));
  }

  @Post(":id/assets")
  @ApiZBody(TrackAsset)
  track(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(TrackAsset) body: z.infer<typeof TrackAsset>) {
    return this.wallets.trackAsset(user.id, id, body);
  }

  @Post(":id/assets/custom")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Track a custom token by contract address (metadata read from the chain; never verified)" })
  @ApiZBody(CustomToken)
  async trackCustom(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(CustomToken) body: z.infer<typeof CustomToken>) {
    await this.wallets.ownedAccountInWallet(user.id, id, body.accountId);
    const { asset, symbolCollision } = await this.tokens.addCustom(user.id, body.networkId, body.contractAddress);
    const wallet = await this.wallets.trackAsset(user.id, id, { accountId: body.accountId, assetId: asset.id });
    return { wallet, asset: presentAsset(asset), symbolCollision };
  }

  @Post(":id/balances/refresh")
  @ApiOperation({ summary: "Read live balances from the chain for every tracked asset" })
  refresh(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.wallets.refreshBalances(user.id, id);
  }
}

@Module({ controllers: [WalletsController], providers: [WalletsService], exports: [WalletsService] })
export class WalletsModule {}
