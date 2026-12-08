/**
 * Synthetic data for load tests and query-plan checks. NEVER point this at a real database.
 *
 *   LOAD_DATABASE_URL=postgresql://…/payzen_load \
 *     node --import @swc-node/register/esm-register scripts/load/seed.ts \
 *       [--users 200] [--txs 300] [--notifications 100] [--out ../ops/load/.data/users.json]
 *
 * Refuses to run unless the database name ends in "_load". Migrations and the reference seed
 * (`npm run db:seed`) must already be applied to it. Creates verified users with a known password,
 * one trusted mobile device and one bearer session each, an EVM wallet, a transaction history of
 * terminal (confirmed, failed or dropped) testnet transactions and notifications. Nothing here is
 * ever broadcast: the hashes and addresses are random. The output file holds the session tokens the
 * k6 scripts send; it is git-ignored and the sessions expire after SESSION_TTL_HOURS (24 h here).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { sha256 } from "../../src/common/crypto.js";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > -1 ? process.argv[i + 1]! : d;
};
const USERS = Number(arg("--users", "200"));
const TXS = Number(arg("--txs", "300"));
const NOTIFICATIONS = Number(arg("--notifications", "100"));
const OUT = resolve(arg("--out", "../ops/load/.data/users.json"));
export const LOAD_PASSWORD = "load-test-password-not-secret-1";

const url = process.env.LOAD_DATABASE_URL;
if (!url) throw new Error("LOAD_DATABASE_URL is required");
const dbName = new URL(url).pathname.slice(1);
if (!dbName.endsWith("_load")) throw new Error(`Refusing to seed "${dbName}": the database name must end in _load`);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 4 }) });
const hex = (n: number) => randomBytes(n).toString("hex");
const DAY = 86_400_000;

async function main() {
  const networks = await prisma.blockchainNetwork.findMany({ where: { family: "EVM", isTestnet: true, enabled: true } });
  if (!networks.length) throw new Error("No enabled EVM testnets: run migrations and `npm run db:seed` on the load database first");
  const natives = await prisma.supportedAsset.findMany({ where: { networkId: { in: networks.map((n) => n.id) }, kind: "NATIVE", enabled: true } });
  const nativeOf = new Map(natives.map((a) => [a.networkId, a.id]));
  // One hash for everyone (64 MiB argon2id takes ~0.3 s): every seeded user shares the password.
  const passwordHash = await argon2.hash(LOAD_PASSWORD, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
  const runId = hex(3);
  const out: { email: string; token: string; deviceKey: string; walletId: string; accountId: string }[] = [];
  const now = Date.now();

  for (let u = 0; u < USERS; u++) {
    const userId = randomUUID();
    const deviceId = randomUUID();
    const walletId = randomUUID();
    const accountId = randomUUID();
    const email = `load-${runId}-${u}@load.payzen.invalid`;
    const token = randomBytes(32).toString("base64url");
    const deviceKey = randomBytes(24).toString("base64url");
    const address = `0x${hex(20)}`;

    await prisma.user.create({
      data: {
        id: userId,
        email,
        passwordHash,
        status: "ACTIVE",
        emailVerifiedAt: new Date(now - 30 * DAY),
        profile: { create: { displayName: `Load ${u}` } },
        settings: { create: {} },
        devices: { create: { id: deviceId, deviceKeyHash: sha256(deviceKey), name: "Load test phone", platform: "ANDROID", trustedAt: new Date(now - 30 * DAY) } },
        sessions: {
          create: {
            deviceId,
            tokenHash: sha256(token),
            expiresAt: new Date(now + DAY),
            idleExpiresAt: new Date(now + DAY),
            authenticatedAt: new Date(now),
          },
        },
        wallets: { create: { id: walletId, name: "Load wallet", kind: "SELF_CUSTODY_CREATED", accounts: { create: { id: accountId, family: "EVM", address } } } },
      },
    });

    // Same tracked assets as a wallet created through the API (every enabled native EVM asset).
    await prisma.walletAsset.createMany({
      data: natives.map((a) => ({ accountId, assetId: a.id, balanceBase: "1000000000000000000", balanceBlock: 1_000_000n, balanceFetchedAt: new Date(now - 60_000) })),
    });

    const txs = Array.from({ length: TXS }, (_, i) => {
      const net = networks[i % networks.length]!;
      const r = Math.random();
      const status = r < 0.9 ? "CONFIRMED" : r < 0.97 ? "FAILED" : "DROPPED";
      const out = i % 3 !== 0;
      const submittedAt = new Date(now - Math.random() * 90 * DAY);
      return {
        userId,
        accountId,
        networkId: net.id,
        assetId: nativeOf.get(net.id) ?? null,
        direction: out ? ("OUT" as const) : ("IN" as const),
        status: status as "CONFIRMED" | "FAILED" | "DROPPED",
        hash: `0x${hex(32)}`,
        fromAddress: out ? address : `0x${hex(20)}`,
        toAddress: out ? `0x${hex(20)}` : address,
        amountBase: (BigInt(1 + Math.floor(Math.random() * 1e6)) * 10n ** 9n).toString(),
        feeBase: status === "DROPPED" ? null : "21000000000000",
        blockNumber: status === "DROPPED" ? null : BigInt(1_000_000 + i),
        confirmations: status === "CONFIRMED" ? net.requiredConfirmations : 0,
        intentVerified: out ? true : null,
        failureCode: status === "FAILED" ? "REVERTED" : status === "DROPPED" ? "DROPPED" : null,
        category: "Transfers",
        submittedAt,
        confirmedAt: status === "CONFIRMED" ? new Date(submittedAt.getTime() + 60_000) : null,
      };
    });
    await prisma.transaction.createMany({ data: txs });

    await prisma.notification.createMany({
      data: Array.from({ length: NOTIFICATIONS }, (_, i) => ({
        userId,
        kind: i % 4 === 0 ? ("SECURITY" as const) : ("TRANSACTION" as const),
        title: "Transaction confirmed",
        body: "A synthetic load-test notification.",
        readAt: i % 2 ? new Date(now - i * 3_600_000) : null,
        createdAt: new Date(now - i * 3_600_000),
      })),
    });

    out.push({ email, token, deviceKey, walletId, accountId });
    if ((u + 1) % 50 === 0) console.log(`${u + 1}/${USERS} users`);
  }

  await prisma.$executeRawUnsafe("ANALYZE");
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ password: LOAD_PASSWORD, users: out }, null, 2));
  console.log(`Seeded ${USERS} users, ${USERS * TXS} transactions, ${USERS * NOTIFICATIONS} notifications → ${OUT}`);
}

await main().finally(() => prisma.$disconnect());
