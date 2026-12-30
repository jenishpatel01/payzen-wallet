/**
 * Client-side checks for account fields. They mirror the server's rules so people see problems
 * while typing; the server still checks everything (backend users/usernames.ts, auth/password.service.ts). Same rules as the web app..
 */

export const USERNAME_HINT = "3–20 characters: a–z, 0–9 and _.";

/** Normalises like the server (drops a leading @, lower-cases) and reports a format problem, if any. */
export function checkUsername(input: string): { username: string; problem: string | null } {
  const username = input.trim().replace(/^@/, "").toLowerCase();
  if (!username) return { username, problem: null };
  if (username.length < 3) return { username, problem: "At least 3 characters." };
  if (username.length > 20) return { username, problem: "At most 20 characters." };
  if (!/^[a-z0-9_]+$/.test(username)) return { username, problem: "Only a–z, 0–9 and _." };
  return { username, problem: null };
}

export type PasswordProblem = { field: "next" | "confirm"; message: string };

/** What is missing from a new password, and whether the confirmation matches. Empty when it can be sent. */
export function passwordProblems(next: string, confirm: string): PasswordProblem[] {
  const missing: string[] = [];
  if (next.length < 10) missing.push("at least 10 characters");
  if (next.length > 128) missing.push("at most 128 characters");
  if (!/[a-z]/.test(next)) missing.push("a lower-case letter");
  if (!/[A-Z]/.test(next)) missing.push("an upper-case letter");
  if (!/\d/.test(next)) missing.push("a number");
  if (!/[^A-Za-z0-9]/.test(next)) missing.push("a symbol");
  const out: PasswordProblem[] = [];
  if (missing.length) out.push({ field: "next", message: `Needs ${missing.join(", ")}.` });
  if (confirm !== next) out.push({ field: "confirm", message: "Passwords don't match." });
  return out;
}
