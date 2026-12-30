import { Injectable } from "@nestjs/common";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ChainFamily } from "../../generated/prisma/enums.js";
import { displayAddress } from "../wallets/wallets.service.js";
import { FAMILY_LABEL } from "../chains/chains.service.js";

const USERNAME = /^[a-z0-9_]{3,20}$/;

/**
 * PAYZEN payment identity (@username → public receiving address).
 * Only users with `discoverable = true` resolve. Responses never include email
 * or any personal data beyond display name and the public address.
 * A lookup proves which address the user published, not that a payment happened.
 */
@Injectable()
export class IdentityService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(usernameInput: string, family?: ChainFamily) {
    const username = usernameInput.replace(/^@/, "").toLowerCase();
    if (!USERNAME.test(username)) throw notFound("PAYZEN identity");
    const profile = await this.prisma.userProfile.findUnique({
      where: { username },
      include: {
        user: {
          include: {
            settings: true,
            wallets: {
              where: { deletedAt: null, status: "ACTIVE", kind: { not: "WATCH_ONLY" } },
              orderBy: { createdAt: "asc" },
              include: { accounts: { orderBy: { createdAt: "asc" } } },
            },
          },
        },
      },
    });
    if (!profile || profile.user.status !== "ACTIVE" || profile.user.settings?.discoverable === false) throw notFound("PAYZEN identity");
    // Default receiving address per family = first account of the oldest active wallet.
    const receive: Partial<Record<ChainFamily, string>> = {};
    for (const w of profile.user.wallets) for (const a of w.accounts) receive[a.family] ??= a.address;
    return {
      userId: profile.userId,
      username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      avatarPreset: profile.avatarPreset,
      addresses: Object.fromEntries(Object.entries(receive).map(([f, a]) => [f.toLowerCase(), displayAddress(f as ChainFamily, a)])),
      address: family ? (receive[family] ?? null) : null,
    };
  }

  /** Address on the given family for @username, or a clear error. */
  async addressFor(usernameInput: string, family: ChainFamily) {
    const id = await this.resolve(usernameInput, family);
    if (!id.address)
      throw unprocessable(ErrorCode.INVALID_ADDRESS, `@${id.username} has no ${FAMILY_LABEL[family]} receiving address on PAYZEN`);
    return { address: id.address, label: id.displayName, userId: id.userId, username: id.username };
  }
}
