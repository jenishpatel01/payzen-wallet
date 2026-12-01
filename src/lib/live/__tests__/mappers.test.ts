import { describe, expect, it } from "vitest";
import { mapPaymentRequest, mapRecipient, mapTransaction, mapWallets } from "../mappers";
import { valueHoldings, portfolioSummary } from "@/lib/portfolio";
import type { NetworkDto, PaymentRequestDto, PortfolioSummary, TransactionDto, WalletDto } from "@/lib/api/types";

const SEPOLIA: NetworkDto = { id: "ethereum-sepolia", key: "ethereum", name: "Ethereum Sepolia", family: "evm", chainId: 11155111, isTestnet: true, nativeSymbol: "ETH", integrationStatus: "implemented", readable: true, transactable: true };
const ADDR = "0x9858effd232b4033e47d90003d41ec34ecaeda94";

const wallet: WalletDto = {
  id: "w1",
  name: "Main",
  kind: "SELF_CUSTODY_CREATED",
  custody: "non-custodial",
  tone: "emerald",
  status: "ACTIVE",
  backupConfirmed: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  accounts: [
    {
      id: "acc1",
      family: "evm",
      address: ADDR,
      label: null,
      ownershipVerified: false,
      assets: [{ id: "wa1", assetId: "asset-eth", networkId: "ethereum-sepolia", symbol: "ETH", decimals: 18, balance: { base: "250000000000000000", formatted: "0.25", atBlock: "1", fetchedAt: "2026-12-01T00:00:00.000Z" } }],
    },
  ],
};

const summary: PortfolioSummary = {
  currency: "USD",
  total: "0",
  partial: true,
  change24h: { value: "0", pct: null, basis: "priced holdings" },
  pnl: { value: null, reason: "No cost basis" },
  holdings: [{ walletId: "w1", accountId: "acc1", assetId: "asset-eth", symbol: "ETH", networkId: "ethereum-sepolia", isTestnet: true, balance: null, price: null, value: null, valueUnavailableReason: "Testnet assets have no market value" }],
};

describe("wallet + portfolio mapping", () => {
  it("keeps exact balances and marks testnet holdings as unpriced with a reason", () => {
    const [w] = mapWallets([wallet], summary, [SEPOLIA]);
    expect(w).toMatchObject({ id: "w1", address: ADDR, backedUp: false, accounts: [{ id: "acc1", family: "evm", address: ADDR }] });
    expect(w!.holdings[0]).toMatchObject({ symbol: "ETH", network: "ethereum", amount: 0.25, live: { amountExact: "0.25", valueUsd: null, valueReason: "Testnet assets have no market value", isTestnet: true } });
    const [v] = valueHoldings(w!.holdings);
    expect(v).toMatchObject({ priced: false, pnlKnown: false, valueUsd: 0 });
    const s = portfolioSummary([w!]);
    expect(s).toMatchObject({ pnlKnown: false, partial: true, total: 0 });
  });

  it("skips assets whose balance hasn't been read yet instead of showing zero", () => {
    const pending: WalletDto = { ...wallet, accounts: [{ ...wallet.accounts[0]!, assets: [{ ...wallet.accounts[0]!.assets[0]!, balance: null }] }] };
    expect(mapWallets([pending], null, [SEPOLIA])[0]!.holdings).toHaveLength(0);
  });
});

describe("transaction mapping", () => {
  const dto: TransactionDto = {
    id: "t1",
    hash: "0xabc",
    explorerUrl: "https://sepolia.etherscan.io/tx/0xabc",
    direction: "out",
    status: "pending",
    uiStatus: "pending",
    networkId: "ethereum-sepolia",
    networkName: "Ethereum Sepolia",
    isTestnet: true,
    asset: { id: "asset-eth", symbol: "ETH", decimals: 18 },
    from: ADDR,
    to: "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238",
    amount: { base: "1000000000000000", formatted: "0.001" },
    fee: { base: "21000000000000", formatted: "0.000021", symbol: "ETH" },
    confirmations: 1,
    requiredConfirmations: 3,
    failure: null,
    submittedAt: "2026-12-01T10:00:00.000Z",
    confirmedAt: null,
  };
  const keys = new Map([["ethereum-sepolia", "ethereum"]]);

  it("maps status, counterparty, explorer link and native fee without inventing fiat values", () => {
    const t = mapTransaction(dto, new Map([[ADDR, "w1"]]), new Map([["0x1c7d4b196cb0c7b01d743fbc6116a902379c7238", "Riya"]]), keys);
    expect(t).toMatchObject({ walletId: "w1", direction: "out", status: "pending", network: "ethereum", counterparty: dto.to, counterpartyLabel: "Riya", explorerUrl: dto.explorerUrl, valueKnown: false, feeLabel: "0.000021 ETH", confirmations: 1, requiredConfirmations: 3 });
    expect(t.usdValue).toBe(0);
  });

  it("uses the sender as counterparty for incoming transfers", () => {
    const t = mapTransaction({ ...dto, direction: "in", from: "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238", to: ADDR }, new Map([[ADDR, "w1"]]), new Map(), keys);
    expect(t).toMatchObject({ direction: "in", counterparty: "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238", walletId: "w1" });
  });
});

describe("payments mapping", () => {
  it("maps cancelled requests to declined and names the counterparty", () => {
    const r: PaymentRequestDto = {
      id: "r1",
      reference: "PZ-1",
      direction: "outgoing",
      status: "cancelled",
      network: { id: "ethereum-sepolia", name: "Ethereum Sepolia" },
      asset: { id: "asset-eth", symbol: "ETH", decimals: 18 },
      amount: { base: "1", formatted: "0.5" },
      receiveAddress: ADDR,
      requester: { username: "aarav", displayName: "Aarav" },
      payer: { username: "riya", displayName: "Riya" },
      note: null,
      qr: { uri: "ethereum:" },
      expiresAt: "2026-12-08T00:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
    };
    expect(mapPaymentRequest(r)).toMatchObject({ status: "declined", from: "@riya", amount: 0.5, direction: "outgoing" });
  });

  it("derives contact initials and network family", () => {
    expect(mapRecipient({ id: "c1", name: "Riya Kapoor", username: "riya", family: "evm", address: ADDR, favorite: true, lastPaidAt: null })).toMatchObject({ initials: "RK", handle: "riya", network: "ethereum", favorite: true });
  });
});
