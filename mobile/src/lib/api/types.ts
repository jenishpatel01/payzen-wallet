/** Response shapes of the PAYZEN backend (backend/src/modules/*). Amounts are decimal strings. */

export interface Amount {
  base: string;
  formatted: string;
}

/** `session` is returned only to the native app (X-PAYZEN-Client: mobile); browsers get cookies instead. */
export type IssuedSession = { token: string; expiresAt: string };
export type LoginResult = { status: "AUTHENTICATED"; user: { id: string; email: string }; session?: IssuedSession } | { status: "OTP_REQUIRED"; challengeId: string; expiresAt: string }
  /** Two-step verification is on: an authenticator or backup code completes the sign-in. */
  | { status: "MFA_REQUIRED"; challengeId: string; expiresAt: string; methods: ("totp" | "backup_code")[] };
export type SessionState = { authenticated: false } | { authenticated: true; user: { id: string; email: string; role: string }; csrfToken: string };

export interface UserSettings {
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
  /** New address waiting for its code */
  pendingEmail?: { value: string; expiresAt: string } | null;
  phone?: { number: string | null; verified: boolean; pending: { value: string; expiresAt: string } | null };
  profile: {
    username: string | null;
    displayName: string;
    firstName?: string | null;
    lastName?: string | null;
    nickname?: string | null;
    bio: string | null;
    location: string | null;
    country: string | null;
    avatarUrl: string | null;
    avatarPreset?: string | null;
  };
  settings: UserSettings | null;
}

export type UsernameAvailability = { username: string; available: boolean; reason: "invalid" | "reserved" | "taken" | "current" | null };
export type PhoneCountry = { country: string; callingCode: string; name: string };
export type AvatarState = { avatarUrl: string | null; avatarPreset: string | null };

export interface Network {
  id: string;
  key: string;
  name: string;
  family: "evm" | "solana" | "tron" | "bitcoin";
  chainId: number | null;
  isTestnet: boolean;
  nativeSymbol: string;
  nativeDecimals: number;
  integrationStatus: "implemented" | "planned";
  readable: boolean;
  transactable: boolean;
  requiredConfirmations: number;
  explorerTxUrl: string | null;
  explorerAddressUrl?: string | null;
  /** What has been verified for this network (not "supported" until a live transaction is verified). */
  supportLevel?: "planned" | "mock_tested" | "live_read_verified" | "live_transaction_verified";
  verification?: { liveRead: string | null; liveTransaction: string | null };
}

export interface AssetDto {
  id: string;
  networkId: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: "native" | "erc20" | "spl" | "trc20";
  contractAddress: string | null;
  standard?: string;
  custom?: boolean;
  hasMarketPrice: boolean;
}

export interface WalletAssetDto {
  id: string;
  assetId: string;
  networkId: string;
  symbol: string;
  decimals: number;
  balance: { base: string; formatted: string; atBlock: string | null; fetchedAt: string | null } | null;
}

export interface WalletDto {
  id: string;
  name: string;
  kind: string;
  custody: "non-custodial";
  tone: string;
  status: string;
  backupConfirmed: boolean;
  createdAt: string;
  accounts: { id: string; family: "evm" | "solana" | "tron"; address: string; label: string | null; ownershipVerified: boolean; assets: WalletAssetDto[] }[];
}

export interface PortfolioHolding {
  walletId: string;
  accountId: string;
  assetId: string;
  symbol: string;
  /** The listed market coin this is, or null (custom and unknown tokens) */
  marketId?: string | null;
  networkId: string;
  isTestnet: boolean;
  balance: { base: string; formatted: string; atBlock: string | null; fetchedAt: string | null; stale: boolean } | null;
  price: { value: string; change24hPct: string | null; source: string; asOf: string; stale: boolean } | null;
  value: string | null;
  valueUnavailableReason: string | null;
}

export interface PortfolioSummary {
  currency: string;
  total: string;
  partial: boolean;
  change24h: { value: string; pct: string | null; basis: string };
  pnl: { value: null; reason: string };
  holdings: PortfolioHolding[];
}

export interface PortfolioHistory {
  available: boolean;
  reason: string | null;
  points: { t: string; value: string; partial: boolean }[];
}

export interface TransactionDto {
  id: string;
  hash: string;
  explorerUrl: string | null;
  direction: "out" | "in" | "self" | "swap" | "approval" | "contract";
  status: "submitted" | "pending" | "confirmed" | "failed" | "dropped";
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
  note: string | null;
  submittedAt: string;
  confirmedAt: string | null;
}

export interface RiskIndicator {
  code: string;
  severity: "info" | "low" | "medium" | "high" | "critical";
  basis: "verified" | "heuristic";
  /** What was found and why it matters. */
  message: string;
  /** Rule that produced it (risk engine), e.g. "permission.grant". */
  rule?: string;
  /** What the user can do about it. */
  recommendation?: string;
}

export interface CopilotAnalysis {
  transactionSummary: string;
  action: string;
  network: { id: string; name: string; isTestnet: boolean };
  destination: { address: string; isContract: boolean | null; label: string | null; knownContact: boolean; ownAccount: boolean; previouslyPaid: boolean };
  asset: { symbol: string; decimals: number } | null;
  amount: Amount | null;
  estimatedFee: (Amount & { symbol: string }) | null;
  requestedPermissions: { kind: string; token: string | null; spender: string; amount: string | null; unlimited: boolean; revokes?: boolean }[];
  riskIndicators: RiskIndicator[];
  /** Capped at "high"; riskSeverity has the full scale. */
  riskLevel: "low" | "medium" | "high";
  riskSeverity?: "low" | "medium" | "high" | "critical";
  /** Always false: the analysis informs, it never blocks. */
  blocking?: false;
  threatIntel?: { provider: string | null; status: "not_configured" | "checked" | "unavailable"; matches: number };
  warnings: string[];
  limitations: string[];
  analysisTimestamp: string;
}

export interface PreparedTransfer {
  intentId: string;
  expiresAt: string;
  review: {
    network: { id: string; name: string; isTestnet: boolean };
    asset: { id: string; symbol: string; decimals: number };
    from: string;
    to: string;
    recipient: { kind: string; label: string | null };
    amount: Amount;
    balance: { before: string; afterAmount: string };
    fee: { estimate: true; symbol: string; method: string; chosen: string; options: { speed: string; expected: string; max: string }[]; extras: { label: string; amount: string }[] };
  };
  unsignedTransaction: Record<string, unknown> & { family: "evm" | "solana" | "tron" };
  analysis: CopilotAnalysis;
}

export interface PaymentRequestDto {
  id: string;
  reference: string;
  direction: "incoming" | "outgoing";
  status: "open" | "paid" | "expired" | "declined" | "cancelled";
  network: { id: string; name: string };
  asset: { id: string; symbol: string; decimals: number };
  amount: Amount;
  receiveAddress: string;
  requester: { username: string | null; displayName: string };
  payer: { username: string | null; displayName: string } | null;
  note: string | null;
  qr: { uri: string };
  expiresAt: string;
  createdAt: string;
}

export interface PaymentLinkDto {
  id: string;
  label: string;
  url: string;
  active: boolean;
  views: number;
  network: { id: string; name: string };
  asset: { id: string; symbol: string };
  amount: Amount | null;
  receiveAddress: string;
  qr: { uri: string };
}

export interface RecipientDto {
  id: string;
  name: string;
  username: string | null;
  family: string;
  address: string;
  favorite: boolean;
  lastPaidAt: string | null;
}

export interface RecurringDto {
  id: string;
  label: string;
  network: { id: string; name: string };
  asset: { id: string; symbol: string };
  recipient: { address: string; name: string | null };
  amount: Amount;
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly";
  nextRunAt: string;
  active: boolean;
  authorization: "manual_approval";
  executions: { id: string; scheduledFor: string; status: string; transactionId: string | null }[];
}

export interface NotificationDto {
  id: string;
  kind: "transaction" | "security" | "payment" | "market" | "system";
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface SecurityOverview {
  checklist: { id: string; ok: boolean; basis: string; detail: string }[];
  counts: { activeSessions: number; devices: number; trustedDevices: number; connectedApps: number; activeApprovals: number; unlimitedApprovals: number };
  note: string;
}

export interface ApprovalDto {
  id: string;
  networkId: string;
  /** erc20: token allowance · nft_operator: setApprovalForAll on a collection · permit2: allowance held inside Permit2 */
  kind: "erc20" | "nft_operator" | "permit2";
  token: { address: string; symbol: string | null; decimals: number | null };
  spender: { address: string; label: string | null };
  allowance: { base: string; formatted: string; unlimited: boolean } | null;
  expiresAt: string | null;
  status: "active" | "revoked" | "expired";
  riskIndicators: { code: string; basis: string; message: string }[];
  lastCheckedAt: string | null;
}

export interface DeviceDto {
  id: string;
  name: string;
  platform: string;
  trusted: boolean;
  current: boolean;
  lastActiveAt: string;
}

export interface ConnectedAppDto {
  id: string;
  name: string;
  domain: string;
  permissions: string[];
  connectedAt: string;
  lastActiveAt: string;
}

export interface SwapQuoteDto {
  quoteId: string;
  provider: string;
  tool: string | null;
  crossChain: boolean;
  from: { networkId: string; symbol: string; amount: string };
  to: { networkId: string; symbol: string; estimatedAmount: string; minimumAmount: string };
  slippageBps: number;
  fees: { name: string; amountBase: string; token: string; amountUsd: string | null; included: boolean }[];
  gasCosts: { amountBase: string; token: string; amountUsd: string | null }[];
  estimatedSeconds: number | null;
  approvalRequired: boolean;
  /** The provider's contract that executes the swap (and that a token approval would be granted to). */
  approvalAddress?: string | null;
  /** Contract the swap transaction calls (pinned list on the server and on this device). */
  router?: string | null;
  expiresAt: string;
  disclaimer: string;
}

export interface PreparedCall {
  intentId: string;
  expiresAt: string;
  review: {
    network: { id: string; name: string; isTestnet: boolean };
    from: string;
    to: string;
    value: { base: string; formatted: string; symbol: string };
    data: { selector: string | null; bytes: number };
    fee: { estimate: true; symbol: string; method: string; expected: string; max: string };
    origin: string | null;
  };
  unsignedTransaction: Record<string, unknown> & { family: "evm" };
  analysis: CopilotAnalysis;
}

export interface SwapExecution {
  orderId: string;
  intentId: string;
  expiresAt: string;
  unsignedTransaction: Record<string, unknown> & { family: "evm" };
  analysis: CopilotAnalysis;
}

export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  categories: string[];
  price: string | null;
  change24hPct: string | null;
  marketCap: string | null;
  marketCapRank: number | null;
  volume24h: string | null;
  high24h: string | null;
  low24h: string | null;
  sparkline: number[];
}

/** Display-only market data; `available: false` carries a reason instead of numbers. */
export type MarketList =
  | { available: true; currency: string; source: string; asOf: string; stale: boolean; coins: MarketCoin[] }
  | { available: false; currency: string; reason: "PROVIDER_NOT_CONFIGURED" | "PRICE_UNAVAILABLE"; coins: [] };

export type ChartRange = "1H" | "1D" | "1W" | "1M" | "1Y";

export interface CoinChart {
  available: boolean;
  points: { t: number; v: number }[];
}

export type CoinProfile =
  | {
      available: true;
      id: string;
      description: string | null;
      homepage: string | null;
      genesisDate: string | null;
      circulatingSupply: string | null;
      totalSupply: string | null;
      maxSupply: string | null;
      allTimeHigh: string | null;
      allTimeLow: string | null;
    }
  | { available: false; id: string };
