import { Controller, Get, Global, Module, Param } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { Public } from "../../common/http.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { CHAIN_ADAPTERS, ChainsService, type ChainAdapters, toNetworkRef } from "./chains.service.js";
import { EvmAdapter } from "./evm.adapter.js";
import { SolanaAdapter } from "./solana.adapter.js";
import { TronAdapter } from "./tron.adapter.js";

const ListQuery = z.object({ testnets: z.enum(["true", "false"]).optional() });

@ApiTags("networks")
@Controller("networks")
class NetworksController {
  constructor(
    private readonly chains: ChainsService,
    private readonly prisma: PrismaService,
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
    const rows = await this.prisma.supportedAsset.findMany({ where: { networkId: id, enabled: true }, orderBy: [{ kind: "asc" }, { symbol: "asc" }] });
    return rows.map(presentAsset);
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
  ],
  exports: [ChainsService, CHAIN_ADAPTERS],
})
export class ChainsModule {}
