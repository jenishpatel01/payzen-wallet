import type { NextRequest } from "next/server";
import { getCoinDetail, marketErrorResponse, parseCurrency } from "@/lib/market/coingecko.server";

/** GET /api/market/coins/:id?currency= — market snapshot, profile and contract deployments. Catalogue ids only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const env = await getCoinDetail(id, parseCurrency(req.nextUrl.searchParams.get("currency")));
    return Response.json(env, { headers: { "cache-control": "public, max-age=60" } });
  } catch (err) {
    return marketErrorResponse(err);
  }
}
