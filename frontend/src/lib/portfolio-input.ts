/** Same shapes the API accepts: decimal strings, up to 24 integer and 18 fractional digits. */
const DECIMAL = /^\d{1,24}(\.\d{1,18})?$/;
const SIGNED = /^-?\d{1,24}(\.\d{1,18})?$/;

/** Strips spaces and thousands separators from a typed amount (what is sent to the API). */
export const cleanDecimal = (v: string) => v.trim().replace(/,/g, "");

/** Checks a decimal the user typed. Returns an error message for the form, or null. */
export function checkDecimal(v: string, { signed = false, required = true, dp }: { signed?: boolean; required?: boolean; dp?: number } = {}) {
  const s = cleanDecimal(v);
  if (!s) return required ? "Required" : null;
  if (!(signed ? SIGNED : DECIMAL).test(s)) return signed ? "Enter a number like 0.5 or -0.5" : "Enter a positive number like 0.5";
  if (/^-?0*(\.0*)?$/.test(s)) return signed ? "Must not be zero" : "Must be greater than zero";
  if (dp !== undefined && (s.split(".")[1] ?? "").replace(/0+$/, "").length > dp) return dp === 0 ? "No decimal places" : `At most ${dp} decimal places`;
  return null;
}
