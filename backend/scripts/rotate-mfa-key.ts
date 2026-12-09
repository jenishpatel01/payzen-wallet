/**
 * Second step of an MFA_ENCRYPTION_KEY rotation (docs/environment.md#rotation): re-encrypts
 * every authenticator secret still under MFA_ENCRYPTION_KEY_PREVIOUS with MFA_ENCRYPTION_KEY.
 *
 *   MFA_ENCRYPTION_KEY=<new> MFA_ENCRYPTION_KEY_PREVIOUS=<old> npm run mfa:rotate-key
 *
 * Idempotent; prints counts only (no user ids, secrets or keys). Backup codes can't be
 * re-encrypted (only their hashes are stored): it reports how many unused ones remain, which
 * still need the previous key.
 */
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { loadEnv } from "../src/config/env.js";
import { PrismaService } from "../src/infra/prisma.service.js";
import { MfaService } from "../src/modules/auth/mfa.service.js";

if (existsSync(".env")) loadEnvFile(".env");
const env = loadEnv();
if (!env.MFA_ENCRYPTION_KEY || !env.MFA_ENCRYPTION_KEY_PREVIOUS) {
  console.error("Set MFA_ENCRYPTION_KEY (new) and MFA_ENCRYPTION_KEY_PREVIOUS (old) first.");
  process.exit(2);
}
const prisma = new PrismaService(env);
try {
  // Re-encryption needs neither security events nor notifications.
  const mfa = new MfaService(prisma, null as never, null as never, env);
  const counts = await mfa.rewrapSecrets();
  const backupCodes = await prisma.mfaBackupCode.count({ where: { usedAt: null } });
  console.log(JSON.stringify({ ...counts, unusedBackupCodes: backupCodes }));
  if (counts.unreadable) {
    console.error(`${counts.unreadable} secret(s) open with neither key. Keep both keys and investigate before removing anything.`);
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
