/**
 * Response shapes returned by the PAYZEN backend (/api/v1). Mirrors the
 * presenters in backend/src. See docs/frontend-integration.md for the full
 * screen-by-screen contract.
 *
 * Conventions:
 * - Success: { data } (lists: { data: [], meta: { nextCursor } }); this client unwraps `data`.
 * - Error: { error: { code, message, details?, requestId } } → ApiError.
 * - Amounts are decimal STRINGS ({ base, formatted }); never parse them into JS numbers for maths.
 * - Fiat values carry provenance (source, asOf, stale) or a reason when unavailable.
 */

export type LoginResult =
  | { status: "AUTHENTICATED"; user: { id: string; email: string } }
  | { status: "OTP_REQUIRED"; challengeId: string; expiresAt: string };

export type SessionState =
  | { authenticated: false }
  | { authenticated: true; user: { id: string; email: string; role: string }; csrfToken: string };

export interface UserSettingsDto {
  currency: "USD" | "EUR" | "GBP" | "INR" | "AED" | "SGD";
  privacyMode: boolean;
  hideDust: boolean;
  safeMode: boolean;
  copilotAutoExplain: boolean;
  defaultNetworkId: string | null;
  showTestnets: boolean;
  discoverable: boolean;
  notifications: { transactions: boolean; security: boolean; payments: boolean; market: boolean; productNews: boolean };
}

export interface UserMe {
  id: string;
  email: string;
  emailVerified: boolean;
  status: string;
  role: string;
  createdAt: string;
  lastLoginAt: string | null;
  profile: { username: string | null; displayName: string; bio: string | null; location: string | null; country: string | null; avatarUrl: string | null };
  settings: UserSettingsDto | null;
}

export interface Amount {
  base: string;
  formatted: string;
}

export interface NetworkDto {
  id: string;
  key: string;
  name: string;
  family: "evm" | "solana" | "bitcoin";
  chainId: number | null;
  isTestnet: boolean;
  nativeSymbol: string;
  integrationStatus: "implemented" | "planned";
  readable: boolean;
  transactable: boolean;
}

export interface TransactionDto {
  id: string;
  hash: string;
  explorerUrl: string | null;
  direction: "out" | "in" | "self" | "swap" | "approval" | "contract";
  status: "submitted" | "pending" | "confirmed" | "failed" | "dropped";
  /** Maps onto the frontend's TxStatus */
  uiStatus: "pending" | "confirmed" | "failed";
  networkId: string;
  networkName: string;
  isTestnet: boolean;
  asset: { id: string | null; symbol: string; decimals: number };
  from: string;
  to: string;
  amount: Amount;
  fee: (Amount & { symbol: string }) | null;
  confirmations: number;
  requiredConfirmations: number;
  failure: { code: string; reason: string | null } | null;
  submittedAt: string;
  confirmedAt: string | null;
}

export interface NotificationDto {
  id: string;
  kind: "transaction" | "security" | "payment" | "market" | "system";
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}
