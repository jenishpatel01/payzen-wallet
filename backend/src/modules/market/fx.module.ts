import { Controller, Get, Global, Module } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { FIAT_CATALOGUE, CURRENCIES } from "../../common/currencies.js";
import { Public } from "../../common/http.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { FxService } from "./fx.service.js";

const RatesQuery = z.object({ base: z.enum(CURRENCIES).default("USD") });

@ApiTags("fx")
@Controller("fx")
class FxController {
  constructor(private readonly fx: FxService) {}

  @Public()
  @Get("currencies")
  @ApiOperation({ summary: "Supported fiat currencies with their ISO 4217 minor units" })
  currencies() {
    return FIAT_CATALOGUE;
  }

  @Public()
  @Get("rates")
  @ApiOperation({ summary: "Exchange rates from the market-data provider, with source and time. Missing currencies are listed as unavailable, never estimated." })
  @ApiZQuery(RatesQuery)
  async rates(@ZQuery(RatesQuery) q: z.infer<typeof RatesQuery>) {
    const table = await this.fx.usdRates();
    const rates = [];
    const unavailable = [];
    for (const code of CURRENCIES) {
      const quote = await this.fx.quote(q.base, code, table);
      if (quote) rates.push({ currency: code, rate: quote.rate.toSignificantDigits(18).toFixed(), source: quote.source, asOf: quote.asOf, stale: quote.stale });
      else unavailable.push(code);
    }
    return { base: q.base, rates, unavailable, reason: unavailable.length ? this.fx.unavailableReason() : null };
  }
}

@Global()
@Module({ controllers: [FxController], providers: [FxService], exports: [FxService] })
export class FxModule {}
