import { applyDecorators, Body, Query, type PipeTransform } from "@nestjs/common";
import { ApiBody, ApiQuery } from "@nestjs/swagger";
import { z, type ZodType } from "zod";
import { ErrorCode, unprocessable } from "./errors.js";

/**
 * Central request validation. Every body and query is parsed by a zod schema;
 * unknown keys are rejected (schemas use z.strictObject) and failures return
 * 422 VALIDATION_FAILED with per-field details.
 */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw unprocessable(
        ErrorCode.VALIDATION_FAILED,
        "Some fields are missing or invalid",
        result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message, code: i.code })),
      );
    }
    return result.data;
  }
}

const jsonSchema = (schema: ZodType) => {
  try {
    return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  } catch {
    return { type: "object" };
  }
};

/** @ZBody(schema): validated body + matching OpenAPI request schema. */
export const ZBody = <T extends ZodType>(schema: T) => Body(new ZodPipe(schema));
export const ApiZBody = (schema: ZodType) => applyDecorators(ApiBody({ schema: jsonSchema(schema) as never }));

/** @ZQuery(schema): validated query string. */
export const ZQuery = <T extends ZodType>(schema: T) => Query(new ZodPipe(schema));
export function ApiZQuery(schema: ZodType) {
  const js = jsonSchema(schema) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
  const decorators = Object.entries(js.properties ?? {}).map(([name, s]) =>
    ApiQuery({ name, required: js.required?.includes(name) ?? false, schema: s as never }),
  );
  return applyDecorators(...decorators);
}

// Shared primitives
export const zUuid = z.uuid();
/** Positive decimal amount as a string, e.g. "0.25" — never a JS number. */
export const zDecimalString = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,40})(?:\.\d{1,36})?$/, "must be a decimal string such as \"12.5\"");
export const zIdempotencyKey = z.string().min(8).max(128).regex(/^[A-Za-z0-9_\-:.]+$/);
/** Validates an optional Idempotency-Key header value (422 on a malformed key). */
export const idempotencyKey = (key: string | undefined) =>
  key === undefined ? undefined : new ZodPipe(zIdempotencyKey).transform(key);
export const zLimit = z.coerce.number().int().min(1).max(100).default(25);
