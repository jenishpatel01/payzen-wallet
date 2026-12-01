import { z } from "zod";
import { badRequest, ErrorCode } from "./errors.js";
import { zLimit } from "./zod.js";

/** Keyset pagination over (createdAt DESC, id DESC). Stable under inserts. */
export const zPageQuery = z.object({
  limit: zLimit,
  cursor: z.string().max(200).optional(),
});

export interface Cursor {
  at: Date;
  id: string;
}

export function encodeCursor(at: Date, id: string) {
  return Buffer.from(`${at.toISOString()}|${id}`).toString("base64url");
}

export function decodeCursor(cursor?: string): Cursor | undefined {
  if (!cursor) return undefined;
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const [iso, id] = raw.split("|");
  const at = new Date(iso ?? "");
  if (!id || Number.isNaN(at.getTime())) throw badRequest(ErrorCode.VALIDATION_FAILED, "Invalid cursor");
  return { at, id };
}

/** Prisma `where` fragment for "rows after the cursor" under DESC ordering. */
export function afterCursor(field: string, c?: Cursor) {
  if (!c) return {};
  return { OR: [{ [field]: { lt: c.at } }, { [field]: c.at, id: { lt: c.id } }] };
}

/** Marker class: the response interceptor renders it as { data, meta: { nextCursor } }. */
export class Page<T> {
  constructor(
    readonly items: T[],
    readonly nextCursor: string | null,
  ) {}
}

/** Fetch limit+1 rows, then call this to split off the next cursor. */
export function toPage<R extends { id: string }, T>(rows: R[], limit: number, at: (r: R) => Date, map: (r: R) => T) {
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const last = slice[slice.length - 1];
  return new Page(slice.map(map), hasMore && last ? encodeCursor(at(last), last.id) : null);
}
