import { api, setCsrfToken, type RequestOptions } from "./client";
import { clearSession, saveSession } from "./session-store";
import type * as T from "./types";

/** Every backend call the app makes, in one place (see docs/mobile.md → API endpoints used). */
/** Keeps the token the backend issued to this app (Keychain/Keystore only). */
async function keep(r: T.LoginResult) {
  if (r.status === "AUTHENTICATED" && r.session) await saveSession(r.session);
  return r;
}

export const auth = {
  session: async (opts?: RequestOptions) => {
    const s = await api.get<T.SessionState>("/auth/session", opts);
    setCsrfToken(s.authenticated ? s.csrfToken : null);
    return s;
  },
  register: (body: { email: string; password: string; displayName: string }) => api.post<{ accepted: true }>("/auth/register", body),
  verifyEmail: async (body: { email: string; code: string }) => keep(await api.post<T.LoginResult>("/auth/verify-email", body)),
  resendVerification: (email: string) => api.post<{ accepted: true }>("/auth/verify-email/resend", { email }),
  login: async (body: { email: string; password: string }) => keep(await api.post<T.LoginResult>("/auth/login", body)),
  verifyLogin: async (body: { challengeId: string; code: string }) => keep(await api.post<T.LoginResult>("/auth/login/verify", body)),
  /** Completes an MFA_REQUIRED sign-in with an authenticator code or a backup code. */
  verifyLoginMfa: async (body: { challengeId: string; code: string }) => keep(await api.post<T.LoginResult>("/auth/login/mfa", body)),
  forgot: (email: string) => api.post<{ accepted: true }>("/auth/forgot-password", { email }),
  /** Sets a new password with the emailed token. Signs out every session, including this one. */
  resetPassword: (body: { token: string; password: string }) => api.post<{ reset: true }>("/auth/reset-password", body),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api.post<{ changed: true; otherSessionsRevoked: number }>("/auth/change-password", body),
  /** Refreshes "recent sign-in" before a sensitive change. `code` is the authenticator or backup code when two-step verification is on. */
  reauthenticate: (body: { password: string; code?: string }) => api.post<{ validUntil: string }>("/auth/reauthenticate", body),
  /** Rotates the session token (absolute expiry unchanged). */
  refresh: async () => {
    const r = await api.post<{ rotated: true; expiresAt: string; session?: T.IssuedSession }>("/auth/refresh");
    if (r.session) await saveSession(r.session);
    return r;
  },
  /** Revokes the session on the server when reachable, and always removes it from this phone. */
  logout: async (everywhere = false) => {
    try {
      await api.post("/auth/logout", { everywhere }, { timeoutMs: 8_000 });
    } finally {
      setCsrfToken(null);
      await clearSession();
    }
  },
};

export const users = {
  me: (o?: RequestOptions) => api.get<T.UserMe>("/users/me", o),
  updateSettings: (patch: Partial<T.UserSettings>) => api.patch<T.UserSettings>("/users/me/settings", patch),
  claimUsername: (username: string) => api.put<{ username: string }>("/users/me/username", { username }),
  updateProfile: (body: Partial<{ firstName: string | null; lastName: string | null; nickname: string | null; displayName: string }>) => api.patch<T.UserMe>("/users/me", body),
  usernameAvailability: (username: string, o?: RequestOptions) => api.get<T.UsernameAvailability>(`/users/me/username-availability?username=${encodeURIComponent(username)}`, o),
  requestEmailChange: (newEmail: string) => api.post<{ pendingEmail: string; expiresAt: string }>("/users/me/email", { newEmail }),
  confirmEmailChange: (code: string) => api.post<{ email: string; otherSessionsRevoked: number }>("/users/me/email/verify", { code }),
  cancelEmailChange: () => api.del<{ cancelled: boolean }>("/users/me/email/pending"),
  phoneCountries: (o?: RequestOptions) => api.get<T.PhoneCountry[]>("/users/me/phone/countries", o),
  requestPhone: (country: string, number: string) => api.post<{ pendingPhone: string; expiresAt: string }>("/users/me/phone", { country, number }),
  confirmPhone: (code: string) => api.post<{ phone: string; verified: true }>("/users/me/phone/verify", { code }),
  removePhone: () => api.del<{ removed: boolean }>("/users/me/phone"),
  /** Base64 JPEG from lib/avatar.ts; the server checks it and stores a 512×512 WebP without metadata. */
  uploadAvatar: (image: string) => api.put<T.AvatarState>("/users/me/avatar", { image, contentType: "image/jpeg" }),
  setAvatarPreset: (preset: string) => api.put<T.AvatarState>("/users/me/avatar/preset", { preset }),
  removeAvatar: () => api.del<T.AvatarState>("/users/me/avatar"),
  /** Closes the account. The server ends every session, so this phone's copy is removed too. */
  deleteAccount: async (password: string) => {
    await api.del<{ deactivated: true }>("/users/me", { password, confirm: "DEACTIVATE" });
    setCsrfToken(null);
    await clearSession();
  },
};

export const chain = {
  networks: (o?: RequestOptions) => api.get<T.Network[]>("/networks?testnets=true", o),
  assets: (networkId: string, o?: RequestOptions) => api.get<T.AssetDto[]>(`/assets?networkId=${encodeURIComponent(networkId)}`, o),
};

export const wallets = {
  list: (o?: RequestOptions) => api.get<T.WalletDto[]>("/wallets", o),
  create: (body: { name: string; kind: "SELF_CUSTODY_CREATED" | "SELF_CUSTODY_IMPORTED" | "WATCH_ONLY"; connector?: string; backupConfirmed?: boolean; accounts: { family: "EVM" | "SOLANA" | "TRON"; address: string; label?: string }[] }) =>
    api.post<T.WalletDto>("/wallets", body),
  addAccount: (id: string, body: { family: "EVM" | "SOLANA" | "TRON"; address: string; label?: string }) => api.post<T.WalletDto>(`/wallets/${id}/accounts`, body),
  update: (id: string, patch: { name?: string; backupConfirmed?: boolean }) => api.patch<T.WalletDto>(`/wallets/${id}`, patch),
  refresh: (id: string) => api.post<{ wallet: T.WalletDto; results: { networkId: string; symbol: string; ok: boolean; error?: string }[] }>(`/wallets/${id}/balances/refresh`),
  ownershipChallenge: (walletId: string, accountId: string) => api.post<{ challengeId: string; message: string }>(`/wallets/${walletId}/accounts/${accountId}/ownership-challenge`),
  ownershipProof: (walletId: string, accountId: string, body: { challengeId: string; signature: string }) => api.post<{ ownershipVerified: true }>(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, body),
};

export const market = {
  coins: (currency: string, o?: RequestOptions) => api.get<T.MarketList>(`/market/coins?currency=${encodeURIComponent(currency)}`, o),
  coin: (id: string, currency: string, o?: RequestOptions) => api.get<T.CoinProfile>(`/market/coins/${encodeURIComponent(id)}?currency=${encodeURIComponent(currency)}`, o),
  chart: (id: string, currency: string, range: T.ChartRange, o?: RequestOptions) =>
    api.get<T.CoinChart>(`/market/coins/${encodeURIComponent(id)}/chart?currency=${encodeURIComponent(currency)}&range=${range}`, o),
};

export const portfolio = {
  summary: (currency: string, o?: RequestOptions) => api.get<T.PortfolioSummary>(`/portfolio/summary?currency=${currency}`, o),
  history: (currency: string, range: string, o?: RequestOptions) => api.get<T.PortfolioHistory>(`/portfolio/history?currency=${currency}&range=${range}`, o),
};

export const txs = {
  list: (q: { limit?: number; cursor?: string; networkId?: string } = {}, o?: RequestOptions) => {
    const p = new URLSearchParams({ limit: String(q.limit ?? 30), ...(q.cursor ? { cursor: q.cursor } : {}), ...(q.networkId ? { networkId: q.networkId } : {}) });
    return api.page<T.TransactionDto>(`/transactions?${p}`, o);
  },
  get: (id: string, o?: RequestOptions) => api.get<T.TransactionDto>(`/transactions/${id}`, o),
  refresh: (id: string) => api.post<T.TransactionDto>(`/transactions/${id}/refresh`),
  prepare: (body: { accountId: string; networkId?: string; assetId?: string; to?: string; amount?: string; feeSpeed?: "slow" | "standard" | "fast"; paymentRequestId?: string }) =>
    api.post<T.PreparedTransfer>("/transactions/prepare", body),
  /** A connected app's EVM contract call, priced and analysed by PAYZEN (WalletConnect eth_sendTransaction). */
  prepareCall: (body: { accountId: string; networkId: string; to: string; data: string; valueBase: string; feeSpeed?: "slow" | "standard" | "fast"; origin?: string }) => api.post<T.PreparedCall>("/transactions/prepare-call", body),
  submit: (body: { intentId: string; signedTransaction?: string; txHash?: string }, idempotencyKey: string) => api.post<T.TransactionDto>("/transactions/submit", body, { idempotencyKey, timeoutMs: 45_000 }),
};

export const payments = {
  resolve: (username: string) => api.get<{ username: string; displayName: string; avatarUrl: string | null; addresses: Record<string, string> }>(`/payments/resolve/${encodeURIComponent(username.replace(/^@/, ""))}`),
  requests: (o?: RequestOptions) => api.page<T.PaymentRequestDto>("/payments/requests?limit=50", o),
  createRequest: (body: { networkId: string; assetId: string; amount: string; receiveAccountId: string; payerUsername?: string; note?: string }, key: string) =>
    api.post<T.PaymentRequestDto>("/payments/requests", body, { idempotencyKey: key }),
  decline: (id: string) => api.post<T.PaymentRequestDto>(`/payments/requests/${id}/decline`),
  links: (o?: RequestOptions) => api.get<T.PaymentLinkDto[]>("/payments/links", o),
  recipients: (o?: RequestOptions) => api.get<T.RecipientDto[]>("/payments/recipients", o),
  recurring: (o?: RequestOptions) => api.get<T.RecurringDto[]>("/payments/recurring", o),
  cancelRecurring: (id: string) => api.del<{ cancelled: true }>(`/payments/recurring/${id}`),
};

export const swaps = {
  quote: (body: { accountId: string; fromNetworkId: string; toNetworkId: string; fromAssetId: string; toAssetId: string; amount: string; slippageBps: number }) => api.post<T.SwapQuoteDto>("/swaps/quote", body),
  /** Builds the unsigned swap transaction for a quote (nothing is signed or sent). */
  execute: (quoteId: string, feeSpeed: "slow" | "standard" | "fast" = "standard") => api.post<T.SwapExecution>("/swaps/execute", { quoteId, feeSpeed }),
};

export const notifications = {
  list: (o?: RequestOptions) => api.page<T.NotificationDto>("/notifications?limit=50", o),
  readAll: () => api.post<{ updated: number }>("/notifications/read-all"),
};

export const security = {
  overview: (o?: RequestOptions) => api.get<T.SecurityOverview>("/security/overview", o),
  approvals: (o?: RequestOptions) => api.get<T.ApprovalDto[]>("/security/approvals", o),
  prepareRevoke: (id: string) => api.post<{ intentId: string; unsignedTransaction: Record<string, unknown>; analysis: T.CopilotAnalysis; fee: { symbol: string; expected: string; max: string } }>(`/security/approvals/${id}/revoke`, {}),
  devices: (o?: RequestOptions) => api.get<T.DeviceDto[]>("/security/devices", o),
  removeDevice: (id: string) => api.del<{ removed: true }>(`/security/devices/${id}`),
  apps: (o?: RequestOptions) => api.get<T.ConnectedAppDto[]>("/security/apps", o),
  /** Records a WalletConnect session in the account's connected-apps list (Security Center). */
  connectApp: (body: { name: string; url: string; networkId?: string; accountId?: string; permissions: string[]; connector: "walletconnect" }) => api.post<T.ConnectedAppDto>("/security/apps", body),
  disconnectApp: (id: string) => api.del<{ disconnected: true }>(`/security/apps/${id}`),
};

export const copilot = {
  analyze: (body: { networkId: string; accountId: string; to: string; assetId?: string; amount?: string; data?: string }) => api.post<T.CopilotAnalysis>("/copilot/analyze", body),
};
