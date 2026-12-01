import { Injectable } from "@nestjs/common";
import argon2 from "argon2";
import { ErrorCode, unprocessable } from "../../common/errors.js";

/**
 * Argon2id, 64 MiB / t=3 / p=1 (above the OWASP minimum).
 * Parameters live in the PHC string, so they can be raised later; old hashes
 * are upgraded on the next successful login (needsRehash).
 */
const OPTIONS = { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** Verified against when the account doesn't exist, so timing doesn't reveal registration. */
  private readonly dummyHash: Promise<string> = argon2.hash("payzen-timing-equaliser", OPTIONS);

  hash(password: string) {
    return argon2.hash(password, OPTIONS);
  }

  async verify(hash: string | null, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash ?? (await this.dummyHash), password);
    } catch {
      return false;
    }
  }

  needsRehash(hash: string) {
    return argon2.needsRehash(hash, OPTIONS);
  }

  /** Same rule the signup screen enforces: 10–128 chars, upper, lower, digit, symbol. */
  assertStrong(password: string, context: { email?: string } = {}) {
    const problems: string[] = [];
    if (password.length < 10) problems.push("at least 10 characters");
    if (password.length > 128) problems.push("at most 128 characters");
    if (!/[a-z]/.test(password)) problems.push("a lower-case letter");
    if (!/[A-Z]/.test(password)) problems.push("an upper-case letter");
    if (!/\d/.test(password)) problems.push("a number");
    if (!/[^A-Za-z0-9]/.test(password)) problems.push("a symbol");
    const local = context.email?.split("@")[0]?.toLowerCase();
    if (local && local.length >= 4 && password.toLowerCase().includes(local)) problems.push("no part of your email address");
    if (problems.length)
      throw unprocessable(ErrorCode.WEAK_PASSWORD, `Password needs ${problems.join(", ")}`, { requirements: problems });
  }
}
