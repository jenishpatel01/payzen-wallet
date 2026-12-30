import { api, type RequestOptions } from "./client";
import type { FiatCurrency } from "@/lib/currencies";

/** My Portfolio (backend/src/modules/portfolio/manual-portfolio.*). All money values are exact decimal strings. */

export type EntryType = "BUY" | "SELL" | "DEPOSIT" | "WITHDRAWAL" | "TRANSFER_IN" | "TRANSFER_OUT" | "ADJUSTMENT";
export type ValueRange = "24H" | "7D" | "1M" | "3M" | "6M" | "1Y" | "ALL";

export interface CostBasisDto {
  currency: string;
  complete: boolean;
  total: string | null;
  average: string | null;
  invested: string;
  realizedPnl: string | null;
  method: "average_cost";
}

export interface ProvenancedPrice {
  value: string;
  currency: string;
  change24hPct: string | null;
  source: string;
  asOf: string;
  stale: boolean;
}

export interface PortfolioHoldingDto {
  id: string;
  source: "manual" | "on_chain";
  verified: boolean;
  kind: "CRYPTO" | "FIAT";
  symbol: string;
  name: string;
  marketId: string | null;
  network: string | null;
  quantity: string | null;
  value: string | null;
  valueUnavailableReason: string | null;
  price: ProvenancedPrice | null;
  change24hPct: string | null;
  // manual only
  notes?: string | null;
  costCurrency?: string;
  costBasis?: CostBasisDto | null;
  fx?: { from: string; to: string; rate: string; source: string; asOf: string; stale: boolean } | null;
  unrealizedPnl?: { value: string; currency: string; pct: string | null; displayValue: string | null } | null;
  // on-chain only
  isTestnet?: boolean;
  walletId?: string;
  balance?: { base: string; formatted: string; atBlock: string | null; fetchedAt: string | null; stale: boolean } | null;
}

export interface EntryDto {
  id: string;
  holdingId: string;
  type: EntryType;
  quantity: string;
  unitPrice: string | null;
  fee: string | null;
  occurredAt: string;
  note: string | null;
  createdAt: string;
  status: "active" | "corrected" | "voided";
  supersededById: string | null;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface ActivityDto extends EntryDto {
  holding: { id: string; symbol: string; name: string; kind: "CRYPTO" | "FIAT"; costCurrency: string };
}

export interface Performer {
  id: string;
  symbol: string;
  name: string;
  basis: "unrealized_pct" | "change_24h_pct";
  pct: string;
}

export interface PortfolioOverview {
  currency: FiatCurrency;
  generatedAt: string;
  totals: {
    value: string;
    partial: boolean;
    manual: { value: string; partial: boolean; count: number };
    onChain: { value: string; partial: boolean; count: number };
    invested: { value: string; complete: boolean; basis: string };
    unrealizedPnl: { value: string; pct: string | null; complete: boolean; basis: string };
    realizedPnl: { value: string; complete: boolean };
    change24h: { value: string; pct: string | null; basis: string };
  };
  holdings: PortfolioHoldingDto[];
  allocation: { symbol: string; value: string; pct: string }[];
  performers: { top: Performer[]; bottom: Performer[] };
  activity: ActivityDto[];
}

export interface ValueHistory {
  currency: FiatCurrency;
  range: ValueRange;
  available: boolean;
  reason: string | null;
  trackingSince: string | null;
  detail: string;
  points: { t: string; value: string; partial: boolean }[];
}

export interface ManualHoldingDetail {
  id: string;
  kind: "CRYPTO" | "FIAT";
  symbol: string;
  name: string;
  marketId: string | null;
  network: string | null;
  notes: string | null;
  costCurrency: string;
  quantity: string | null;
  costBasis: CostBasisDto | null;
  entries: EntryDto[];
}

export interface NewHoldingBody {
  kind: "CRYPTO" | "FIAT";
  marketId?: string | null;
  symbol?: string;
  name?: string;
  currency?: string;
  network?: string | null;
  quantity: string;
  averagePrice?: string | null;
  costCurrency?: string;
  acquiredAt?: string | null;
  notes?: string | null;
}

export interface EntryBody {
  type: EntryType;
  quantity: string;
  unitPrice?: string | null;
  fee?: string | null;
  occurredAt: string;
  note?: string | null;
}

export const myPortfolioApi = {
  catalogue: () => api.get<{ marketId: string; symbol: string; name: string }[]>("/portfolio/catalogue"),
  overview: (currency?: string, o?: RequestOptions) => api.get<PortfolioOverview>(`/portfolio/overview${currency ? `?currency=${currency}` : ""}`, o),
  history: (range: ValueRange, currency?: string) => api.get<ValueHistory>(`/portfolio/value-history?range=${range}${currency ? `&currency=${currency}` : ""}`),
  holding: (id: string) => api.get<ManualHoldingDetail>(`/portfolio/holdings/${id}`),
  create: (body: NewHoldingBody) => api.post<ManualHoldingDetail>("/portfolio/holdings", body),
  update: (id: string, body: { name?: string; network?: string | null; notes?: string | null }) => api.patch<ManualHoldingDetail>(`/portfolio/holdings/${id}`, body),
  archive: (id: string) => api.del<{ archived: true }>(`/portfolio/holdings/${id}`),
  addEntry: (holdingId: string, body: EntryBody) => api.post<EntryDto>(`/portfolio/holdings/${holdingId}/entries`, body),
  correct: (entryId: string, body: EntryBody) => api.post<EntryDto>(`/portfolio/entries/${entryId}/correct`, body),
  void: (entryId: string, reason: string) => api.post<EntryDto>(`/portfolio/entries/${entryId}/void`, { reason }),
};
