import { Controller, HttpCode, Module, Post } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { toBaseUnits } from "../../common/amounts.js";
import { CurrentUser, type AuthUser } from "../../common/http.js";
import { ApiZBody, zDecimalString, ZBody } from "../../common/zod.js";
import { ChainsService } from "../chains/chains.service.js";
import { WalletsModule } from "../wallets/wallets.module.js";
import { WalletsService } from "../wallets/wallets.service.js";
import { CopilotService } from "./copilot.service.js";
import { NoThreatIntelProvider, THREAT_INTEL_PROVIDER } from "./risk/threat-intel.js";

const AnalyzeBody = z.strictObject({
  networkId: z.string().max(40),
  accountId: z.uuid(),
  to: z.string().trim().min(26).max(64),
  /** Native value in base units (EVM contract calls) */
  valueBase: z.string().regex(/^\d{1,78}$/).optional(),
  data: z.string().regex(/^0x([0-9a-fA-F]{2})*$/).max(2 * 64 * 1024).optional(),
  assetId: z.uuid().optional(),
  amount: zDecimalString.optional(),
});

@ApiTags("copilot")
@ApiCookieAuth()
@Controller("copilot")
class CopilotController {
  constructor(
    private readonly copilot: CopilotService,
    private readonly chains: ChainsService,
    private readonly wallets: WalletsService,
  ) {}

  @Post("analyze")
  @HttpCode(200)
  @ApiOperation({
    summary: "Explain a transaction before signing",
    description: "Returns verified facts and heuristic risk indicators. Never guarantees safety, never signs.",
  })
  @ApiZBody(AnalyzeBody)
  async analyze(@CurrentUser() user: AuthUser, @ZBody(AnalyzeBody) body: z.infer<typeof AnalyzeBody>) {
    const account = await this.wallets.ownedAccount(user.id, body.accountId);
    const network = await this.chains.readableNetwork(body.networkId);
    const to = this.chains.normaliseAddress(network.family, body.to, "destination");
    const asset = body.assetId ? await this.chains.getAsset(network.id, body.assetId) : null;
    return this.copilot.analyze({
      userId: user.id,
      network,
      from: account.address,
      to,
      value: BigInt(body.valueBase ?? "0"),
      data: body.data,
      asset,
      amountBase: asset && body.amount ? toBaseUnits(body.amount, asset.decimals) : null,
    });
  }
}

@Module({
  imports: [WalletsModule],
  controllers: [CopilotController],
  // No threat-intelligence provider ships with PAYZEN; bind a real one here when one is contracted.
  providers: [CopilotService, { provide: THREAT_INTEL_PROVIDER, useClass: NoThreatIntelProvider }],
  exports: [CopilotService],
})
export class CopilotModule {}
