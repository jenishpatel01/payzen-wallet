import { Controller, Get, Global, Module, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { Public } from "../../common/http.js";
import { ApiZBody, ApiZQuery, ZBody, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { CHAIN_ADAPTERS, ChainsService, type ChainAdapters, toNetworkRef } from "./chains.service.js";
import { EvmAdapter } from "./evm.adapter.js";
import { SolanaAdapter } from "./solana.adapter.js";
import { TronAdapter } from "./tron.adapter.js";
import { tokenStandard, TokenRegistryService } from "./token-registry.service.js";

const ListQuery = z.object({ testnets: z.enum(["true", "false"]).optional() });
const Inspect = z.strictObject({ contractAddress: z.string().trim().min(26).max(64) });

@ApiTags("networks")
@Controller("networks")
class NetworksController {
  constructor(
    private readonly chains: ChainsService,
    private readonly prisma: PrismaService,
    private readonly tokens: TokenRegistryService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Network registry with honest integration status per network" })
  @ApiZQuery(ListQuery)
  list(@ZQuery(ListQuery) q: z.infer<typeof ListQuery>) {
    return this.chains.listNetworks({ includeTestnets: q.testnets !== "false" });
  }

  @Public()
  @Get(":id/status")
  @ApiOperation({ summary: "Live RPC health for one network" })
  async status(@Param("id") id: string) {
    const n = await this.chains.readableNetwork(id);
    const health = await this.chains.adapter(n.family).health(toNetworkRef(n));
    return { networkId: n.id, ...health, checkedAt: new Date() };
  }

  @Public()
  @Get(":id/assets")
  @ApiOperation({ summary: "Assets supported on a network" })
  async assets(@Param("id") id: string) {
    await this.chains.getNetwork(id);
    // The network's asset list is the verified registry; custom tokens appear only in the wallets that added them.
    const rows = await this.prisma.supportedAsset.findMany({ where: { networkId: id, enabled: true, isCustom: false }, orderBy: [{ kind: "asc" }, { symbol: "asc" }] });
    return rows.map(presentAsset);
  }

  @Post(":id/tokens/inspect")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Read a token contract's metadata from the chain (nothing is stored)" })
  @ApiZBody(Inspect)
  inspect(@Param("id") id: string, @ZBody(Inspect) body: z.infer<typeof Inspect>) {
    return this.tokens.inspect(id, body.contractAddress);
  }
}

export function presentAsset(a: {
  id: string;
  networkId: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: string;
  contractAddress: string | null;
  priceSourceId: string | null;
  logoPath: string | null;
  verified: boolean;
  isCustom?: boolean;
}) {
  return {
    id: a.id,
    networkId: a.networkId,
    symbol: a.symbol,
    name: a.name,
    decimals: a.decimals,
    kind: a.kind.toLowerCase(),
    contractAddress: a.contractAddress,
    hasMarketPrice: a.priceSourceId !== null,
    logo: a.logoPath,
    verified: a.verified,
    /** ERC-20, BEP-20, TRC-20, SPL or native */
    standard: tokenStandard(a.networkId, a.kind as never),
    custom: a.isCustom ?? false,
  };
}

@Global()
@Module({
  controllers: [NetworksController],
  providers: [
    {
      provide: CHAIN_ADAPTERS,
      inject: [ENV],
      useFactory: (env: Env): ChainAdapters => ({
        EVM: new EvmAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS),
        SOLANA: new SolanaAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS),
        TRON: new TronAdapter(env.rpcUrls, env.RPC_TIMEOUT_MS, { apiKey: env.TRONGRID_API_KEY }),
      }),
    },
    ChainsService,
    TokenRegistryService,
  ],
  exports: [ChainsService, TokenRegistryService, CHAIN_ADAPTERS],
})
export class ChainsModule {}
