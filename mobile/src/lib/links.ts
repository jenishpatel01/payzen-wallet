/** Parsing for links the app receives (emails, QR codes, deep links). Pure functions. */

/** Accepts the emailed reset link as-is (…/reset-password?token=…) or just its token. */
export function resetTokenFromInput(input: string): string | null {
  const v = input.trim();
  const m = /[?&]token=([A-Za-z0-9_-]{20,100})(?:&|$)/.exec(v);
  if (m) return m[1]!;
  return /^[A-Za-z0-9_-]{20,100}$/.test(v) ? v : null;
}
