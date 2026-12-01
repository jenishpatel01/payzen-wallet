import { getTrending, marketErrorResponse } from "@/lib/market/coingecko.server";

/** GET /api/market/trending — catalogue ids currently among the provider's most-searched coins. */
export async function GET() {
  try {
    const env = await getTrending();
    return Response.json(env, { headers: { "cache-control": "public, max-age=300" } });
  } catch (err) {
    return marketErrorResponse(err);
  }
}
