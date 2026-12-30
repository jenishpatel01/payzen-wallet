/** View models consumed by screens. Both data sources (live API, preview fixtures) produce these. */

export type TxStatus = "pending" | "confirmed" | "failed";
export type TxDirection = "out" | "in" | "self" | "swap" | "approval" | "contract";

export interface Holding {
  key: string;
  /** The listed market coin this is; absent for custom and unknown tokens */
  marketId?: string | null;
  assetId: string | null;
  walletId: string;
  accountId: string;
  symbol: string;
  name: string;
  networkId: string;
  networkName: string;
  isTestnet: boolean;
  decimals: number;
  /** Decimal string; null = not loaded yet */
  balance: string | null;
  /** Fiat price as decimal string; null = no trustworthy price */
  price: string | null;
  value: string | null;
  change24h: string | null;
  /** Why value is null, in plain words */
  unavailable: string | null;
}

export interface Overview {
  currency: string;
  total: string | null;
  partial: boolean;
  change24hValue: string | null;
  change24hPct: string | null;
  holdings: Holding[];
  /** True when every number is sample data (preview mode) */
  sample: boolean;
  balancesAsOf: string | null;
}

export interface SeriesPoint {
  t: number;
  v: number;
}

export interface Series {
  available: boolean;
  reason: string | null;
  points: SeriesPoint[];
  sample: boolean;
}

export interface WalletItem {
  id: string;
  name: string;
  kind: string;
  address: string;
  accountId: string;
  backupConfirmed: boolean;
  accounts: { id: string; family: string; address: string }[];
}

export interface TxItem {
  id: string;
  direction: TxDirection;
  status: TxStatus;
  rawStatus: string;
  symbol: string;
  amount: string;
  toSymbol?: string;
  toAmount?: string;
  fiat: string | null;
  counterparty: string;
  counterpartyLabel: string | null;
  networkId: string;
  networkName: string;
  timestamp: string;
  fee: string | null;
  feeSymbol: string | null;
  hash: string;
  explorerUrl: string | null;
  confirmations: number;
  requiredConfirmations: number;
  failureReason: string | null;
  note: string | null;
}

export interface Contact {
  id: string;
  name: string;
  username: string | null;
  address: string;
  favorite: boolean;
  lastPaidAt: string | null;
}

export interface PaymentRequestItem {
  id: string;
  reference: string;
  direction: "incoming" | "outgoing";
  status: string;
  counterparty: string;
  amount: string;
  symbol: string;
  networkName: string;
  note: string | null;
  createdAt: string;
  qrUri: string | null;
}

export interface PaymentLinkItem {
  id: string;
  label: string;
  url: string;
  amount: string | null;
  symbol: string;
  active: boolean;
  views: number;
}

export interface RecurringItem {
  id: string;
  label: string;
  recipient: string;
  amount: string;
  symbol: string;
  networkName: string;
  frequency: string;
  nextRunAt: string;
  active: boolean;
  awaitingApproval: number;
}

export interface NotificationItem {
  id: string;
  kind: "transaction" | "security" | "payment" | "market" | "system";
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface CheckItem {
  id: string;
  title: string;
  ok: boolean;
  basis: string;
  detail: string;
  action?: { label: string; href: string };
}

export interface ApprovalItem {
  id: string;
  token: string;
  /** Token or NFT collection contract. */
  tokenAddress: string;
  kind: "erc20" | "nft_operator" | "permit2";
  spender: string;
  spenderAddress: string;
  networkId: string;
  networkName: string;
  allowance: string;
  unlimited: boolean;
  status: "active" | "revoked" | "expired";
  notes: { code: string; basis: string; message: string }[];
}

export interface DeviceItem {
  id: string;
  name: string;
  platform: string;
  current: boolean;
  trusted: boolean;
  lastActiveAt: string;
}

export interface AppItem {
  id: string;
  name: string;
  domain: string;
  permissions: string[];
  connectedAt: string;
}

export interface SecurityData {
  checklist: CheckItem[];
  approvals: ApprovalItem[];
  devices: DeviceItem[];
  apps: AppItem[];
  sample: boolean;
}

export interface Profile {
  displayName: string;
  username: string | null;
  email: string | null;
  /** Uploaded picture path (/api/v1/avatars/:id) */
  avatarUrl?: string | null;
  /** Built-in avatar key (lib/avatar-presets.ts) */
  avatarPreset?: string | null;
}

export interface NetworkItem {
  id: string;
  name: string;
  family: string;
  isTestnet: boolean;
  transactable: boolean;
  nativeSymbol: string;
  /** What was verified for this network (live: from the backend; preview: none). */
  supportLevel?: "planned" | "mock_tested" | "live_read_verified" | "live_transaction_verified";
}

export interface Insight {
  id: string;
  title: string;
  body: string;
  tone: "neutral" | "positive" | "warning";
}

export type Range = "1D" | "1W" | "1M" | "1Y" | "ALL";
