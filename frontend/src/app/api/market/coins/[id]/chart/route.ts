import type { NextRequest } from "next/server";
import { getChart, marketErrorResponse, parseCurrency, parseRange } from "@/lib/market/coingecko.server";

/** GET /api/market/coins/:id/chart?range=1H|24H|7D|1M|1Y|ALL&currency= — historical prices. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    const env = await getChart(id, parseRange(sp.get("range")), parseCurrency(sp.get("currency")));
    return Response.json(env, { headers: { "cache-control": "public, max-age=60" } });
  } catch (err) {
    return marketErrorResponse(err);
  }
}
