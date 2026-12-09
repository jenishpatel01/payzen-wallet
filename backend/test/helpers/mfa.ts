import { expect } from "vitest";
import { base32Decode, hotp, timeStep } from "../../src/modules/auth/totp.js";
import { api, type Session } from "./app.js";

/** Code for the current step plus `offset` (the server accepts ±1 step; each step only once). */
export const codeAt = (secret: string, offset = 0) => hotp(base32Decode(secret), timeStep(Date.now()) + BigInt(offset));

/** Turns on two-step verification for the session's account. The app needs MFA_ENCRYPTION_KEY. */
export async function enableMfa(s: Session) {
  const setup = await api(s).post("/auth/mfa/totp/setup");
  expect(setup.status).toBe(200);
  const secret = setup.body.data.secret as string;
  const enable = await api(s).post("/auth/mfa/totp/enable", { code: codeAt(secret) });
  expect(enable.status).toBe(200);
  return { secret, backupCodes: enable.body.data.backupCodes as string[] };
}
