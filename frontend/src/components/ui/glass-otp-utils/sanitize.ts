export type OtpCharset = "numeric" | "alphanumeric";

/**
 * Keeps only characters a code can contain, upper-cased, cut to `length`. Pasted text such as
 * "Your code: 123-456" becomes "123456"; letters never reach a numeric code.
 */
export function sanitizeOtp(raw: string, charset: OtpCharset, length: number) {
  const kept = charset === "numeric" ? raw.replace(/\D/g, "") : raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return kept.slice(0, length);
}
