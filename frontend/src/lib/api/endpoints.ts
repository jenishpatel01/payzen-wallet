import { api } from "./client";

type AvatarState = { avatarUrl: string | null; avatarPreset: string | null };
import type {
  ApprovalDto,
  AssetDto,
  ConnectedAppDto,
  CopilotAnalysis,
  DeviceDto,
  NetworkDto,
  NotificationDto,
  PaymentLinkDto,
  PaymentRequestDto,
  PhoneCountry,
  PortfolioHistory,
  PortfolioSummary,
  PreparedRevoke,
  PreparedTransfer,
  RecipientDto,
  RecurringDto,
  SecurityEventDto,
  SecurityOverview,
  SessionDto,
  SwapQuoteDto,
  TransactionDto,
  UserMe,
  UsernameAvailability,
  UserSettingsDto,
  WalletDto,
} from "./types";

/**
 * Typed wrappers for every backend endpoint the web wallet uses
 * (backend/src/modules/*, documented in docs/api.md). All calls go to the
 * same-origin /api/v1 proxy with the session cookie and CSRF header.
 */

const q = (params: Record<string, string | number | boolean | undefined | null>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export const usersApi = {
  me: () => api.get<UserMe>("/users/me"),
  updateProfile: (
    body: Partial<{ displayName: string; firstName: string | null; lastName: string | null; nickname: string | null; bio: string | null; location: string | null; country: string | null }>,
  ) => api.patch<UserMe>("/users/me", body),
  claimUsername: (username: string) => api.put<{ username: string }>("/users/me/username", { username }),
  usernameAvailability: (username: string, signal?: AbortSignal) => api.get<UsernameAvailability>(`/users/me/username-availability?username=${encodeURIComponent(username)}`, signal),
  requestEmailChange: (newEmail: string) => api.post<{ pendingEmail: string; expiresAt: string }>("/users/me/email", { newEmail }),
  confirmEmailChange: (code: string) => api.post<{ email: string; otherSessionsRevoked: number }>("/users/me/email/verify", { code }),
  cancelEmailChange: () => api.del<{ cancelled: boolean }>("/users/me/email/pending"),
  phoneCountries: () => api.get<PhoneCountry[]>("/users/me/phone/countries"),
  requestPhone: (country: string, number: string) => api.post<{ pendingPhone: string; expiresAt: string }>("/users/me/phone", { country, number }),
  confirmPhone: (code: string) => api.post<{ phone: string; verified: true }>("/users/me/phone/verify", { code }),
  removePhone: () => api.del<{ removed: boolean }>("/users/me/phone"),
  /** Closes the account and ends every session; personal data is erased after the server's grace period. */
  deleteAccount: (password: string) => api.del<{ deactivated: true }>("/users/me", { password, confirm: "DEACTIVATE" }),
  /** Base64 JPEG, PNG or WebP (no data: prefix needed); the server re-encodes it to a 512×512 WebP. */
  uploadAvatar: (image: string, contentType: "image/jpeg" | "image/png" | "image/webp") => api.put<AvatarState>("/users/me/avatar", { image, contentType }),
  setAvatarPreset: (preset: string) => api.put<AvatarState>("/users/me/avatar/preset", { preset }),
  removeAvatar: () => api.del<AvatarState>("/users/me/avatar"),
  updateSettings: (body: Partial<UserSettingsDto>) => api.patch<UserSettingsDto>("/users/me/settings", body),
};

export const chainApi = {
  networks: (testnets = true) => api.get<NetworkDto[]>(`/networks${q({ testnets })}`),
  assets: (networkId?: string) => api.get<AssetDto[]>(`/assets${q({ networkId })}`),
};

export const walletsApi = {
  list: () => api.get<WalletDto[]>("/wallets"),
  create: (body: { name: string; kind: "SELF_CUSTODY_CREATED" | "SELF_CUSTODY_IMPORTED" | "WATCH_ONLY"; tone?: "emerald" | "graphite" | "silver"; backupConfirmed?: boolean; accounts: { family: "EVM" | "SOLANA"; address: string; label?: string }[] }) =>
    api.post<WalletDto>("/wallets", body),
  update: (id: string, body: Partial<{ name: string; tone: "emerald" | "graphite" | "silver"; backupConfirmed: boolean }>) => api.patch<WalletDto>(`/wallets/${id}`, body),
  remove: (id: string) => api.del<{ removed: true; note: string }>(`/wallets/${id}`),
  refreshBalances: (id: string) => api.post<WalletDto>(`/wallets/${id}/balances/refresh`, {}),
  trackAsset: (id: string, body: { accountId: string; assetId: string }) => api.post<unknown>(`/wallets/${id}/assets`, body),
  ownershipChallenge: (id: string, accountId: string) => api.post<{ challengeId: string; message: string; expiresAt: string; signWith: string }>(`/wallets/${id}/accounts/${accountId}/ownership-challenge`, {}),
  ownershipProof: (id: string, accountId: string, body: { challengeId: string; signature: string }) => api.post<{ verified: boolean }>(`/wallets/${id}/accounts/${accountId}/ownership-proof`, body),
};

export const portfolioApi = {
  summary: (currency = "USD") => api.get<PortfolioSummary>(`/portfolio/summary${q({ currency })}`),
  history: (range: "1W" | "1M" | "3M" | "1Y" | "ALL", currency = "USD") => api.get<PortfolioHistory>(`/portfolio/history${q({ range, currency })}`),
};

export type FeeSpeed = "slow" | "standard" | "fast";

export const txApi = {
  list: (params: { walletId?: string; networkId?: string; limit?: number; cursor?: string } = {}) => api.page<TransactionDto>(`/transactions${q({ limit: 50, ...params })}`),
  get: (id: string) => api.get<TransactionDto>(`/transactions/${id}`),
  refresh: (id: string) => api.post<TransactionDto>(`/transactions/${id}/refresh`, {}),
  /** Plain transfer: networkId + assetId + to + amount. Paying a request: paymentRequestId (the backend fills the rest from the request). */
  prepare: (body: { accountId: string; networkId?: string; assetId?: string; to?: string; amount?: string; feeSpeed?: FeeSpeed; note?: string; paymentRequestId?: string; recurringExecutionId?: string }) =>
    api.post<PreparedTransfer>("/transactions/prepare", body),
  /** Exactly one of signedTransaction / txHash. Reuse the same idempotency key when retrying the same submission. */
  submit: (body: { intentId: string; signedTransaction?: string; txHash?: string }, idempotencyKey: string) => api.post<TransactionDto>("/transactions/submit", body, { idempotencyKey }),
};

export const paymentsApi = {
  resolve: (username: string) => api.get<{ userId: string; username: string; displayName: string; avatarUrl: string | null; addresses: Partial<Record<"evm" | "solana", string>>; address: string | null }>(`/payments/resolve/${encodeURIComponent(username.replace(/^@/, ""))}`),
  requests: () => api.page<PaymentRequestDto>("/payments/requests?limit=50"),
  createRequest: (body: { networkId: string; assetId: string; amount: string; receiveAccountId: string; payerUsername?: string; note?: string; expiresInHours?: number }, idempotencyKey: string) =>
    api.post<PaymentRequestDto>("/payments/requests", body, { idempotencyKey }),
  declineRequest: (id: string) => api.post<PaymentRequestDto>(`/payments/requests/${id}/decline`, {}),
  cancelRequest: (id: string) => api.post<PaymentRequestDto>(`/payments/requests/${id}/cancel`, {}),
  links: () => api.get<PaymentLinkDto[]>("/payments/links"),
  createLink: (body: { label: string; networkId: string; assetId: string; amount?: string; receiveAccountId: string }) => api.post<PaymentLinkDto>("/payments/links", body),
  setLinkActive: (id: string, active: boolean) => api.patch<PaymentLinkDto>(`/payments/links/${id}`, { active }),
  recipients: () => api.get<RecipientDto[]>("/payments/recipients"),
  addRecipient: (body: { name: string; family: "EVM" | "SOLANA"; address?: string; username?: string; favorite?: boolean }) => api.post<RecipientDto>("/payments/recipients", body),
  updateRecipient: (id: string, body: { name?: string; favorite?: boolean }) => api.patch<RecipientDto>(`/payments/recipients/${id}`, body),
  recurring: () => api.get<RecurringDto[]>("/payments/recurring"),
  createRecurring: (body: { label: string; accountId: string; networkId: string; assetId: string; to: string; amount: string; frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "QUARTERLY"; startAt: string }) =>
    api.post<RecurringDto>("/payments/recurring", body),
  updateRecurring: (id: string, body: { active?: boolean; label?: string }) => api.patch<RecurringDto>(`/payments/recurring/${id}`, body),
  cancelRecurring: (id: string) => api.del<{ cancelled: true }>(`/payments/recurring/${id}`),
};

export const swapsApi = {
  quote: (body: { accountId: string; fromNetworkId: string; toNetworkId: string; fromAssetId: string; toAssetId: string; amount: string; slippageBps?: number }) => api.post<SwapQuoteDto>("/swaps/quote", body),
  /** Turns a quote into a backend-prepared, Copilot-analysed transaction to sign (then POST /transactions/submit). */
  execute: (quoteId: string, feeSpeed: FeeSpeed = "standard") =>
    api.post<{ intentId: string; expiresAt: string; unsignedTransaction: Record<string, unknown> & { family: "evm" }; analysis: CopilotAnalysis }>("/swaps/execute", { quoteId, feeSpeed }),
};

export const securityApi = {
  overview: () => api.get<SecurityOverview>("/security/overview"),
  events: () => api.page<SecurityEventDto>("/security/events?limit=50"),
  resolveEvent: (id: string) => api.post<{ resolved: true }>(`/security/events/${id}/resolve`, {}),
  sessions: () => api.get<SessionDto[]>("/security/sessions"),
  revokeSession: (id: string) => api.del<{ revoked: true; current: boolean }>(`/security/sessions/${id}`),
  revokeOtherSessions: () => api.post<{ revoked: number }>("/security/sessions/revoke-others", {}),
  devices: () => api.get<DeviceDto[]>("/security/devices"),
  trustDevice: (id: string) => api.post<DeviceDto>(`/security/devices/${id}/trust`, {}),
  removeDevice: (id: string) => api.del<{ removed: true }>(`/security/devices/${id}`),
  approvals: () => api.get<ApprovalDto[]>("/security/approvals"),
  scanApprovals: (body: { accountId: string; networkId: string }) => api.post<{ scannedBlocks: { from: string; to: string }; discovered: number; approvals: ApprovalDto[] }>("/security/approvals/scan", body),
  prepareRevoke: (id: string, feeSpeed: FeeSpeed = "standard") => api.post<PreparedRevoke>(`/security/approvals/${id}/revoke`, { feeSpeed }),
  apps: () => api.get<ConnectedAppDto[]>("/security/apps"),
  disconnectApp: (id: string) => api.del<{ disconnected: true; note: string }>(`/security/apps/${id}`),
};

export const notificationsApi = {
  list: () => api.page<NotificationDto>("/notifications?limit=50"),
  unreadCount: () => api.get<{ unread: number }>("/notifications/unread-count"),
  read: (id: string) => api.post<NotificationDto>(`/notifications/${id}/read`, {}),
  readAll: () => api.post<{ updated: number }>("/notifications/read-all", {}),
};

export const copilotApi = {
  analyze: (body: { networkId: string; accountId: string; to: string; valueBase?: string; data?: string; assetId?: string; amount?: string }) => api.post<CopilotAnalysis>("/copilot/analyze", body),
};
