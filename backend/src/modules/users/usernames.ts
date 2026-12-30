/** PAYZEN payment identity (@username): lower-case, 3–20 characters, a–z, 0–9 and _. */
export const USERNAME = /^[a-z0-9_]{3,20}$/;

/**
 * Names nobody may claim: staff and system roles, product and route names, and words people
 * read as official. Anything starting with "payzen" is refused too, so "payzen_support" can't
 * be used to impersonate the team.
 */
const RESERVED = new Set([
  "abuse", "account", "accounts", "admin", "administrator", "api", "app", "assistant", "billing", "bot",
  "ceo", "compliance", "contact", "copilot", "customer_service", "email", "founder", "help",
  "helpdesk", "info", "legal", "login", "mail", "me", "mod", "moderator", "no_reply", "noreply", "null",
  "official", "owner", "payment", "payments", "privacy", "register", "root", "security", "settings",
  "signin", "signup", "staff", "status", "support", "system", "team", "undefined", "verify",
  "verification", "wallet", "wallets", "www",
]);

export type UsernameRefusal = "invalid" | "reserved";

/** Normalises what a user typed: drops a leading @ and lower-cases. */
export const normaliseUsername = (input: string) => input.trim().replace(/^@/, "").toLowerCase();

/** Why a username can never be claimed, or null if it may be (whether it is free is a separate check). */
export function usernameRefusal(username: string): UsernameRefusal | null {
  if (!USERNAME.test(username)) return "invalid";
  if (RESERVED.has(username) || username.startsWith("payzen")) return "reserved";
  return null;
}
