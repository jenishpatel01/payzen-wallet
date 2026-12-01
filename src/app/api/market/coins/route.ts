import type { NextRequest } from "next/server";
import { getMarkets, marketErrorResponse, parseCurrency } from "@/lib/market/coingecko.server";

/** GET /api/market/coins?currency=INR|USD — live snapshot of the PAYZEN catalogue. */
export async function GET(req: NextRequest) {
  try {
    const env = await getMarkets(parseCurrency(req.nextUrl.searchParams.get("currency")));
    return Response.json(env, { headers: { "cache-control": "public, max-age=30" } });
  } catch (err) {
    return marketErrorResponse(err);
  }
}
