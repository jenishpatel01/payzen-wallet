import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeMfaKey, decryptSecret, base32Decode, hotp, timeStep } from "../../src/modules/auth/totp.js";
import { MfaService } from "../../src/modules/auth/mfa.service.js";
import { loadEnv } from "../../src/config/env.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";

/** Rotating MFA_ENCRYPTION_KEY without locking enrolled users out. */
const OLD = randomBytes(32).toString("base64url");
const NEW = randomBytes(32).toString("base64url");
const codeAt = (secret: string, offset = 0) => hotp(base32Decode(secret), timeStep(Date.now()) + BigInt(offset));

let before: TestContext;
const apps: TestContext[] = [];
afterAll(async () => {
  for (const a of [before, ...apps]) await a?.app.close();
});

async function enrol(s: Session) {
  const secret = (await api(s).post("/auth/mfa/totp/setup")).body.data.secret as string;
  const enable = await api(s).post("/auth/mfa/totp/enable", { code: codeAt(secret) });
  expect(enable.status).toBe(200);
  return { secret, backupCodes: enable.body.data.backupCodes as string[] };
}
const stored = (ctx: TestContext, userId: string) => ctx.prisma.userMfa.findUniqueOrThrow({ where: { userId } });
const opensWith = (key: string, row: { userId: string; totpSecretEnc: string }) => {
  try {
    decryptSecret(decodeMfaKey(key), row.totpSecretEnc, row.userId);
    return true;
  } catch {
    return false;
  }
};

describe("MFA key rotation", () => {
  let ada: Session & { secret: string; backupCodes: string[] };
  let bob: Session & { secret: string; backupCodes: string[] };

  beforeAll(async () => {
    before = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: OLD } });
    await resetDb(before.prisma, before.app);
    const a = await signUp(before, "ada@example.com");
    ada = { ...a, ...(await enrol(a)) };
    const b = await signUp(before, "bob@example.com");
    bob = { ...b, ...(await enrol(b)) };
  });

  it("keeps old secrets and backup codes working with the previous key, re-encrypting on use", async () => {
    const rotated = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: NEW, MFA_ENCRYPTION_KEY_PREVIOUS: OLD } });
    apps.push(rotated);
    const mfa = rotated.app.get(MfaService);
    expect(opensWith(OLD, await stored(rotated, ada.userId))).toBe(true);

    expect(await mfa.verify(ada.userId, codeAt(ada.secret, 1))).toBe("totp");
    const row = await stored(rotated, ada.userId);
    expect(opensWith(NEW, row)).toBe(true); // re-encrypted on use
    expect(opensWith(OLD, row)).toBe(false);

    expect(await mfa.verify(ada.userId, ada.backupCodes[0]!)).toBe("backup_code"); // hashed under the old key

    // The script's step: everything left under the old key moves to the new one.
    expect(await mfa.rewrapSecrets()).toEqual({ rewrapped: 1, current: 1, unreadable: 0 });
    expect(opensWith(NEW, await stored(rotated, bob.userId))).toBe(true);
    expect(await mfa.rewrapSecrets()).toEqual({ rewrapped: 0, current: 2, unreadable: 0 });
  });

  it("works with the new key alone once secrets are re-encrypted; old backup codes then stop", async () => {
    const after = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: NEW } });
    apps.push(after);
    const mfa = after.app.get(MfaService);
    await after.prisma.userMfa.updateMany({ data: { lastUsedStep: null } }); // allow the current step again
    expect(await mfa.verify(bob.userId, codeAt(bob.secret))).toBe("totp");
    await expect(mfa.verify(bob.userId, bob.backupCodes[0]!)).rejects.toMatchObject({ code: "INVALID_CODE" });
    // New backup codes are hashed under the new key.
    const fresh = await mfa.replaceBackupCodes(bob.userId);
    expect(await mfa.verify(bob.userId, fresh[0]!)).toBe("backup_code");
  });

  it("rejects a previous key without a current one, or equal to it", () => {
    const base = { ...process.env } as Record<string, string>;
    expect(() => loadEnv({ ...base, MFA_ENCRYPTION_KEY: "", MFA_ENCRYPTION_KEY_PREVIOUS: OLD })).toThrow(/MFA_ENCRYPTION_KEY/);
    expect(() => loadEnv({ ...base, MFA_ENCRYPTION_KEY: NEW, MFA_ENCRYPTION_KEY_PREVIOUS: NEW })).toThrow(/MFA_ENCRYPTION_KEY_PREVIOUS/);
  });
});
