import { Logger } from "@nestjs/common";
import {
  BlockNotFoundError,
  createPublicClient,
  custom,
  decodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  hexToString,
  http,
  numberToHex,
  isAddress,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Chain,
  type EIP1193RequestFn,
  type Hex,
  type PublicClient,
} from "viem";
import { nftOperatorAbi, permit2Abi, PERMIT2_ADDRESS } from "./approvals-abi.js";
import { arbitrum, arbitrumSepolia, avalanche, avalancheFuji, base, baseSepolia, bsc, bscTestnet, mainnet, optimism, optimismSepolia, polygon, polygonAmoy, sepolia } from "viem/chains";
import {
  BroadcastRejectedError,
  RpcUnavailableError,
  SignedTxError,
  type AssetRef,
  type Balance,
  type CallRequest,
  type ChainAdapter,
  type ChainTxStatus,
  type FeeEstimate,
  type FeeOption,
  type FeeSpeed,
  type NetworkHealth,
  type PoolReport,
  type NetworkRef,
  type ObservedTransfer,
  type PreparedTx,
  type TokenMetadata,
  type TransferRequest,
  type VerifiedSignedTx,
} from "./chain.types.js";
import { EndpointIdentityError, endpointLabel, InconsistentRpcError, ProviderPool, type PoolOptions } from "./rpc/provider-pool.js";

type RawRequest = (args: { method: string; params?: unknown }) => Promise<unknown>;

const VIEM_CHAINS: Record<number, Chain> = Object.fromEntries(
  [mainnet, sepolia, base, baseSepolia, arbitrum, arbitrumSepolia, optimism, optimismSepolia, polygon, polygonAmoy, bsc, bscTestnet, avalanche, avalancheFuji].map((c) => [c.id, c]),
);

/** A transaction that isn't seen for this long, with its nonce consumed or not, is treated as dropped. */
const DROP_AFTER_MS = 30 * 60_000;

const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();

/**
 * True for transport-level failures (timeouts, HTTP errors, unreachable hosts).
 * viem wraps these inside call/estimate errors, so the whole cause chain is checked.
 */
export function isTransportFailure(err: unknown): boolean {
  for (let e = err as { name?: string; code?: string; cause?: unknown } | undefined, depth = 0; e && depth < 8; e = e.cause as typeof e, depth++) {
    if (/^(HttpRequestError|TimeoutError|WebSocketRequestError|SocketClosedError|FetchError|AbortError|RpcUnavailableError)$/.test(e.name ?? "")) return true;
    if (e.code === "ECONNREFUSED" || e.code === "ENOTFOUND" || e.code === "ECONNRESET") return true;
  }
  return false;
}
/** Provider failures worth trying another endpoint for. JSON-RPC answers (reverts, nonce errors) are not. */
export function isRetryableEvmError(err: unknown): boolean {
  if (isTransportFailure(err)) return true;
  for (let e = err as { code?: number; status?: number; message?: string; cause?: unknown } | undefined, depth = 0; e && depth < 8; e = e.cause as typeof e, depth++) {
    if (e.status === 429 || (e.status !== undefined && e.status >= 500)) return true;
    if (e.code === -32005) return true; // limit exceeded
    if (/rate limit|too many requests|capacity exceeded/i.test(e.message ?? "")) return true;
  }
  return false;
}

const normData = (d: string | null | undefined) => (d && d !== "0x" ? d.toLowerCase() : "0x");

/**
 * Transaction types PAYZEN prepares and accepts. EIP-4844 (blob) and EIP-7702
 * (set-code: delegates the account to a contract, i.e. hands over control) are
 * never part of a reviewed transfer, so they are refused outright.
 */
const ALLOWED_TX_TYPES = new Set(["legacy", "eip2930", "eip1559"]);
/** Signed gas limit may exceed the reviewed one by at most 50%. */
const MAX_GAS_INCREASE_PCT = 150n;

/** The EVM fields that must match between the prepared intent and what was signed / broadcast. */
export function compareEvmTx(
  prepared: Record<string, unknown>,
  actual: { chainId?: number | null; to?: string | null; value?: bigint | null; data?: string | null; nonce?: number | bigint | null; maxFeePerGas?: bigint | null; gasPrice?: bigint | null; type?: string | null },
): string[] {
  const problems: string[] = [];
  if (actual.type && !ALLOWED_TX_TYPES.has(actual.type)) problems.push(`transaction type ${actual.type} is not allowed`);
  if (Number(prepared.chainId) !== Number(actual.chainId)) problems.push("chainId differs");
  if (lower(prepared.to as string) !== lower(actual.to)) problems.push("destination differs");
  if (BigInt(String(prepared.value ?? "0")) !== (actual.value ?? 0n)) problems.push("value differs");
  if (normData(prepared.data as string) !== normData(actual.data)) problems.push("call data differs");
  return problems;
}

export interface EvmAdapterOptions {
  /** Tests: replaces the HTTP transport of each endpoint, keeping the provider pool in play. */
  transportFactory?: (network: NetworkRef, url: string) => RawRequest;
  pool?: Partial<Omit<PoolOptions<RawRequest>, "timeoutMs" | "isRetryable" | "verifyIdentity">>;
}

export class EvmAdapter implements ChainAdapter {
  readonly family = "EVM" as const;
  private readonly log = new Logger("EvmAdapter");
  private readonly clients = new Map<string, PublicClient>();
  private readonly pools = new Map<string, ProviderPool<RawRequest>>();

  constructor(
    private readonly rpcUrls: Record<string, string[]>,
    private readonly timeoutMs: number,
    /** Injected in tests to replace the whole RPC client (no provider pool). */
    private readonly clientFactory?: (network: NetworkRef) => PublicClient,
    private readonly options: EvmAdapterOptions = {},
  ) {}

  normaliseAddress(address: string): string | null {
    const a = address.trim();
    return isAddress(a, { strict: false }) ? a.toLowerCase() : null;
  }

  normaliseTxHash(hash: string): string | null {
    const h = hash.trim();
    return /^0x[0-9a-fA-F]{64}$/.test(h) ? h.toLowerCase() : null;
  }

  async matchesIntentOnChain(network: NetworkRef, hash: string, prepared: Record<string, unknown>, from: string): Promise<boolean | null> {
    const onchain = await this.fetchTransaction(network, hash);
    if (!onchain) return null;
    return onchain.from === from.toLowerCase() && compareEvmTx(prepared, onchain).length === 0;
  }

  client(network: NetworkRef): PublicClient {
    const cached = this.clients.get(network.id);
    if (cached) return cached;
    let client: PublicClient;
    if (this.clientFactory) client = this.clientFactory(network);
    else {
      const chain = network.chainId ? VIEM_CHAINS[network.chainId] : undefined;
      const pool = this.pool(network);
      // viem keeps doing ABI work, receipts and error typing; the pool decides which endpoint answers.
      const request = (({ method, params }: { method: string; params?: unknown }) =>
        pool.run((req) => req({ method, params }), { failoverOnly: method === "eth_sendRawTransaction" })) as EIP1193RequestFn;
      client = createPublicClient({ chain, transport: custom({ request }, { retryCount: 0 }) }) as PublicClient;
    }
    this.clients.set(network.id, client);
    return client;
  }

  /** One provider pool per network, each endpoint pinned to the network's chain id. */
  pool(network: NetworkRef): ProviderPool<RawRequest> {
    const cached = this.pools.get(network.id);
    if (cached) return cached;
    const urls = this.rpcUrls[network.id];
    if (!urls?.length) throw new RpcUnavailableError(network.id, new Error("No RPC URL configured"));
    const chain = network.chainId ? VIEM_CHAINS[network.chainId] : undefined;
    const endpoints = urls.map((url) => ({
      label: endpointLabel(url),
      client: this.options.transportFactory?.(network, url) ?? (http(url, { timeout: this.timeoutMs, retryCount: 0 })({ chain, retryCount: 0 }).request as RawRequest),
    }));
    const pool = new ProviderPool<RawRequest>(network.id, endpoints, {
      ...this.options.pool,
      timeoutMs: this.timeoutMs,
      isRetryable: isRetryableEvmError,
      verifyIdentity: async (req) => {
        if (network.chainId === null) return;
        const reported = Number(BigInt((await req({ method: "eth_chainId" })) as string));
        if (reported !== network.chainId) throw new EndpointIdentityError(`endpoint reports chain id ${reported}, expected ${network.chainId}`);
      },
    });
    this.pools.set(network.id, pool);
    return pool;
  }

  /**
   * Before a transaction is reported final, every configured provider is asked
   * for the receipt. Different block hashes or statuses mean the answer can't be
   * trusted yet, so this returns false. With a single provider there is nothing
   * to compare (health() reports quorumCapable: false).
   */
  private async receiptAgreed(network: NetworkRef, hash: string, blockHash: string, status: string): Promise<boolean> {
    const pool = this.clientFactory ? null : this.pool(network);
    if (!pool || pool.size < 2) return true;
    const key = (r: unknown) => {
      const x = r as { blockHash?: string; status?: string } | null;
      return x ? `${lower(x.blockHash)}|${x.status}` : "none";
    };
    try {
      const r = await pool.quorum((req) => req({ method: "eth_getTransactionReceipt", params: [hash] }), key, 2);
      const agreed = key(r.value) === `${lower(blockHash)}|${status === "success" ? "0x1" : "0x0"}`;
      if (!agreed) this.log.warn(`${network.id}: receipt for ${hash} differs between providers; not confirming yet`);
      return agreed;
    } catch (err) {
      if (err instanceof InconsistentRpcError || err instanceof RpcUnavailableError) return false;
      throw err;
    }
  }

  /**
   * True only when every provider that answers reports no receipt for the transaction. Any
   * provider that has one, or providers that disagree, mean "not absent": the caller keeps
   * waiting instead of declaring the transaction dropped. Unreachable providers throw
   * RpcUnavailableError (the monitor retries on its next tick).
   */
  private async receiptAbsentEverywhere(network: NetworkRef, hash: string): Promise<boolean> {
    const pool = this.clientFactory ? null : this.pool(network);
    if (!pool) return (await this.client(network).request({ method: "eth_getTransactionReceipt", params: [hash as Hex] })) === null;
    try {
      const r = await pool.quorum((req) => req({ method: "eth_getTransactionReceipt", params: [hash] }), (x) => (x ? "seen" : "none"), pool.size);
      return r.value === null;
    } catch (err) {
      if (err instanceof InconsistentRpcError) return false;
      throw err;
    }
  }

  private async rpc<T>(network: NetworkRef, fn: (c: PublicClient) => Promise<T>): Promise<T> {
    try {
      return await fn(this.client(network));
    } catch (err) {
      if (err instanceof RpcUnavailableError || err instanceof TransactionReceiptNotFoundError || err instanceof TransactionNotFoundError) throw err;
      if (isTransportFailure(err)) throw new RpcUnavailableError(network.id, err);
      throw err;
    }
  }

  /**
   * Log queries read nothing the caller controls, so any failure is the provider's: public
   * endpoints refuse wide ranges or queries without a contract address.
   */
  private logScan<T>(network: NetworkRef, fn: (c: PublicClient) => Promise<T>): Promise<T> {
    return this.rpc(network, async (c) => {
      try {
        return await fn(c);
      } catch (err) {
        throw new RpcUnavailableError(network.id, err);
      }
    });
  }

  async getBalance(network: NetworkRef, asset: AssetRef, owner: string): Promise<Balance> {
    return this.rpc(network, async (c) => {
      const atBlock = await c.getBlockNumber({ cacheTime: 0 });
      const address = getAddress(owner);
      if (asset.kind === "NATIVE") return { value: await c.getBalance({ address, blockNumber: atBlock }), atBlock };
      const value = await c.readContract({
        address: getAddress(asset.contractAddress!),
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [address],
        blockNumber: atBlock,
      });
      return { value, atBlock };
    });
  }

  async readAllowance(network: NetworkRef, token: string, owner: string, spender: string) {
    return this.rpc(network, async (c) => {
      const atBlock = await c.getBlockNumber({ cacheTime: 0 });
      const value = await c.readContract({
        address: getAddress(token),
        abi: erc20Abi,
        functionName: "allowance",
        args: [getAddress(owner), getAddress(spender)],
        blockNumber: atBlock,
      });
      return { value, atBlock };
    });
  }

  /** True when the address has contract code (used by the Copilot). */
  async isContract(network: NetworkRef, address: string) {
    return this.rpc(network, async (c) => {
      const code = await c.getCode({ address: getAddress(address) });
      return !!code && code !== "0x";
    });
  }

  /**
   * ERC-20 / BEP-20 metadata from the contract. Older tokens return bytes32
   * symbols/names, so both encodings are accepted; unreadable fields are null.
   */
  async readTokenMetadata(network: NetworkRef, contract: string): Promise<TokenMetadata> {
    return this.rpc(network, async (c) => {
      const address = getAddress(contract);
      const code = await c.getCode({ address });
      if (!code || code === "0x") return { isContract: false as const };
      const text = async (fn: "symbol" | "name") => {
        const data = (await c.call({ to: address, data: fn === "symbol" ? "0x95d89b41" : "0x06fdde03" }).catch(() => null))?.data;
        if (!data || data === "0x") return null;
        try {
          return decodeAbiParameters([{ type: "string" }], data)[0];
        } catch {
          return data.length === 66 ? hexToString(data as Hex, { size: 32 }).replace(/\0+$/, "") : null;
        }
      };
      const decimals = await c.readContract({ address, abi: erc20Abi, functionName: "decimals" }).catch(() => null);
      return { isContract: true as const, symbol: await text("symbol"), name: await text("name"), decimals: decimals === null ? null : Number(decimals) };
    });
  }

  async latestBlockNumber(network: NetworkRef) {
    return this.latestBlock(network);
  }

  /** Canonical block hash at a height. With 2+ providers they must agree (InconsistentRpcError otherwise). */
  async canonicalBlockHash(network: NetworkRef, height: bigint): Promise<string | null> {
    if (!this.clientFactory && (this.rpcUrls[network.id]?.length ?? 0) > 0) {
      const pool = this.pool(network);
      if (pool.size >= 2) {
        const read = async (req: RawRequest) => ((await req({ method: "eth_getBlockByNumber", params: [numberToHex(height), false] })) as { hash?: string } | null)?.hash?.toLowerCase() ?? null;
        return (await pool.quorum(read, (h) => String(h), 2)).value;
      }
    }
    return this.rpc(network, async (c) => {
      const b = await c.getBlock({ blockNumber: height }).catch((err: unknown) => {
        if (err instanceof BlockNotFoundError) return null;
        throw err;
      });
      return b?.hash?.toLowerCase() ?? null;
    });
  }

  /**
   * Incoming transfers in [from, to]:
   *  - token: Transfer(from, to, value) logs from the given contracts, filtered by recipient topic
   *    (logs exist only for successful calls);
   *  - native: a scan of each block's transactions (value > 0 to a recipient), with the receipt's status.
   * Native value moved by contracts (internal transfers) needs trace APIs and is not detected.
   */
  async scanBlocks(network: NetworkRef, from: bigint, to: bigint, recipients: Set<string>, tokens: Set<string>, opts: { native: boolean }): Promise<ObservedTransfer[]> {
    if (!recipients.size || from > to) return [];
    return this.rpc(network, async (c) => {
      const out: ObservedTransfer[] = [];
      const event = erc20Abi.find((x) => x.type === "event" && x.name === "Transfer") as Extract<(typeof erc20Abi)[number], { type: "event"; name: "Transfer" }>;
      const list = [...recipients];
      if (tokens.size) {
        for (let i = 0; i < list.length; i += 100) {
          const logs = await c.getLogs({ address: [...tokens].map((t) => getAddress(t)), event, args: { to: list.slice(i, i + 100).map((r) => getAddress(r)) }, fromBlock: from, toBlock: to });
          for (const l of logs) {
            if (l.removed || l.blockNumber === null || !l.transactionHash || !l.blockHash) continue;
            out.push({ txHash: l.transactionHash.toLowerCase(), eventIndex: l.logIndex ?? 0, blockNumber: l.blockNumber, blockHash: l.blockHash.toLowerCase(), from: lower(l.args.from), to: lower(l.args.to), contract: l.address.toLowerCase(), amount: l.args.value ?? 0n, success: true });
          }
        }
      }
      if (opts.native) {
        for (let n = from; n <= to; n++) {
          const b = await c.getBlock({ blockNumber: n, includeTransactions: true });
          for (const tx of b.transactions) {
            if (!tx.to || tx.value === 0n || !recipients.has(tx.to.toLowerCase())) continue;
            const r = await c.getTransactionReceipt({ hash: tx.hash });
            out.push({ txHash: tx.hash.toLowerCase(), eventIndex: -1, blockNumber: n, blockHash: (b.hash ?? "").toLowerCase(), from: tx.from.toLowerCase(), to: tx.to.toLowerCase(), contract: null, amount: tx.value, success: r.status === "success" });
          }
        }
      }
      return out;
    });
  }

  /** Approval(owner, spender) logs in a bounded block window (discovery for the Approval Firewall). */
  async scanApprovalLogs(network: NetworkRef, owner: string, fromBlock: bigint, toBlock: bigint) {
    return this.logScan(network, async (c) => {
      const logs = await c.getLogs({
        event: erc20Abi.find((x) => x.type === "event" && x.name === "Approval") as Extract<(typeof erc20Abi)[number], { type: "event"; name: "Approval" }>,
        args: { owner: getAddress(owner) },
        fromBlock,
        toBlock,
        // ERC-721 Approval has the same signature with tokenId indexed (4 topics): not an allowance.
        strict: true,
      });
      return logs.map((l) => ({ token: l.address.toLowerCase(), spender: lower(l.args.spender), blockNumber: l.blockNumber }));
    });
  }

  /** ERC-721 / ERC-1155 ApprovalForAll(owner, operator, approved) logs for an owner. */
  async scanOperatorApprovalLogs(network: NetworkRef, owner: string, fromBlock: bigint, toBlock: bigint) {
    return this.logScan(network, async (c) => {
      const event = nftOperatorAbi.find((x) => x.type === "event" && x.name === "ApprovalForAll") as Extract<(typeof nftOperatorAbi)[number], { type: "event"; name: "ApprovalForAll" }>;
      const logs = await c.getLogs({ event, args: { owner: getAddress(owner) }, fromBlock, toBlock, strict: true });
      return logs.map((l) => ({ token: l.address.toLowerCase(), spender: lower(l.args.operator), blockNumber: l.blockNumber }));
    });
  }

  /** Permit2 Approval and Permit logs for an owner: allowances kept inside the Permit2 contract. */
  async scanPermit2Logs(network: NetworkRef, owner: string, fromBlock: bigint, toBlock: bigint) {
    return this.logScan(network, async (c) => {
      const out: { token: string; spender: string; blockNumber: bigint | null }[] = [];
      for (const name of ["Approval", "Permit"] as const) {
        const event = permit2Abi.find((x) => x.type === "event" && x.name === name) as Extract<(typeof permit2Abi)[number], { type: "event"; name: "Approval" }>;
        const logs = await c.getLogs({ address: getAddress(PERMIT2_ADDRESS), event, args: { owner: getAddress(owner) }, fromBlock, toBlock, strict: true });
        for (const l of logs) out.push({ token: lower(l.args.token), spender: lower(l.args.spender), blockNumber: l.blockNumber });
      }
      return out;
    });
  }

  async readOperatorApproval(network: NetworkRef, collection: string, owner: string, operator: string) {
    return this.rpc(network, async (c) => {
      const atBlock = await c.getBlockNumber({ cacheTime: 0 });
      const approved = await c.readContract({ address: getAddress(collection), abi: nftOperatorAbi, functionName: "isApprovedForAll", args: [getAddress(owner), getAddress(operator)], blockNumber: atBlock });
      return { approved, atBlock };
    });
  }

  /** Permit2 allowance: amount (uint160) and expiry (unix seconds; 0 = never set). */
  async readPermit2Allowance(network: NetworkRef, owner: string, token: string, spender: string) {
    return this.rpc(network, async (c) => {
      const atBlock = await c.getBlockNumber({ cacheTime: 0 });
      const [amount, expiration] = await c.readContract({ address: getAddress(PERMIT2_ADDRESS), abi: permit2Abi, functionName: "allowance", args: [getAddress(owner), getAddress(token), getAddress(spender)], blockNumber: atBlock });
      return { amount, expiration: Number(expiration), atBlock };
    });
  }

  async latestBlock(network: NetworkRef) {
    return this.rpc(network, (c) => c.getBlockNumber({ cacheTime: 0 }));
  }

  private async estimateFees(network: NetworkRef, c: PublicClient, gas: bigint): Promise<FeeEstimate> {
    const now = new Date().toISOString();
    const history = await c.getFeeHistory({ blockCount: 10, rewardPercentiles: [10, 50, 90], blockTag: "latest" }).catch(() => null);
    const latestBase = history?.baseFeePerGas?.at(-1);
    if (history && latestBase !== undefined && history.reward?.length) {
      const pct = (i: number) => {
        const vals = history.reward!.map((r) => r[i] ?? 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        return vals[Math.floor(vals.length / 2)] ?? 0n;
      };
      const speeds: [FeeSpeed, bigint][] = [["slow", pct(0)], ["standard", pct(1)], ["fast", pct(2)]];
      const options: FeeOption[] = speeds.map(([speed, tip]) => {
        // Max fee tolerates the base fee doubling before inclusion (standard EIP-1559 practice).
        const maxFeePerGas = latestBase * 2n + tip;
        return {
          speed,
          expectedFeeBase: gas * (latestBase + tip),
          maxFeeBase: gas * maxFeePerGas,
          params: { type: "eip1559", gas: gas.toString(), maxFeePerGas: maxFeePerGas.toString(), maxPriorityFeePerGas: tip.toString() },
        };
      });
      return { options, method: "eth_feeHistory over 10 blocks (median of p10/p50/p90 priority fees)", estimatedAt: now, extras: [] };
    }
    // Legacy-fee networks
    const gasPrice = await c.getGasPrice();
    const mk = (speed: FeeSpeed, num: bigint, den: bigint): FeeOption => {
      const gp = (gasPrice * num) / den;
      return { speed, expectedFeeBase: gas * gp, maxFeeBase: gas * gp, params: { type: "legacy", gas: gas.toString(), gasPrice: gp.toString() } };
    };
    return { options: [mk("slow", 100n, 100n), mk("standard", 110n, 100n), mk("fast", 125n, 100n)], method: "eth_gasPrice (legacy pricing)", estimatedAt: now, extras: [] };
  }

  private async build(network: NetworkRef, from: string, to: string, value: bigint, data: Hex | undefined, speed: FeeSpeed): Promise<PreparedTx> {
    return this.rpc(network, async (c) => {
      const account = getAddress(from);
      const nonce = await c.getTransactionCount({ address: account, blockTag: "pending" });
      const estimated = await c.estimateGas({ account, to: getAddress(to), value, data });
      // Plain transfers use exactly 21000; contract calls get a 20% safety margin.
      const gas = data ? (estimated * 120n) / 100n : estimated;
      const fee = await this.estimateFees(network, c, gas);
      const chosen = fee.options.find((o) => o.speed === speed) ?? fee.options[1]!;
      const unsignedTx: Record<string, unknown> = {
        chainId: network.chainId,
        from: account,
        to: getAddress(to),
        value: value.toString(),
        data: data ?? "0x",
        nonce,
        ...chosen.params,
      };
      return { unsignedTx, fee, chosen, nonce: BigInt(nonce) };
    });
  }

  prepareTransfer(network: NetworkRef, req: TransferRequest): Promise<PreparedTx> {
    if (req.asset.kind === "NATIVE") return this.build(network, req.from, req.to, req.amount, undefined, req.speed);
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [getAddress(req.to), req.amount] });
    return this.build(network, req.from, req.asset.contractAddress!, 0n, data, req.speed);
  }

  prepareCall(network: NetworkRef, req: CallRequest): Promise<PreparedTx> {
    return this.build(network, req.from, req.to, req.value, req.data, req.speed);
  }

  async verifySigned(network: NetworkRef, signed: string, prepared: Record<string, unknown>, expectedFrom: string): Promise<VerifiedSignedTx> {
    if (!/^0x[0-9a-fA-F]+$/.test(signed) || signed.length > 2 * 128 * 1024) throw new SignedTxError("invalid", "Signed transaction must be a 0x-prefixed hex string");
    let tx: ReturnType<typeof parseTransaction>;
    let signer: string;
    try {
      tx = parseTransaction(signed as Hex);
      signer = await recoverTransactionAddress({ serializedTransaction: signed as never });
    } catch {
      throw new SignedTxError("invalid", "Could not decode the signed transaction or recover its signer");
    }
    if (!("r" in tx) || !tx.r) throw new SignedTxError("invalid", "The transaction is not signed");
    if (lower(signer) !== lower(expectedFrom)) throw new SignedTxError("mismatch", "The transaction was signed by a different account");
    // A valid signature proves who signed, not what was reviewed: every security-relevant field is compared.
    const problems = compareEvmTx(prepared, { chainId: tx.chainId, to: tx.to, value: tx.value, data: tx.data, nonce: tx.nonce, type: tx.type });
    // The nonce was chosen at prepare time. A different one could replace another pending transaction.
    if (prepared.nonce !== undefined && Number(prepared.nonce) !== tx.nonce) problems.push("nonce differs");
    const accessList = (tx as { accessList?: unknown[] }).accessList;
    if (accessList?.length) problems.push("access list added");
    const preparedGas = BigInt(String(prepared.gas ?? "0"));
    const signedGas = tx.gas ?? 0n;
    if (preparedGas > 0n && signedGas * 100n > preparedGas * MAX_GAS_INCREASE_PCT) problems.push("gas limit raised more than 50%");
    if (problems.length) throw new SignedTxError("mismatch", `Signed transaction does not match the reviewed one: ${problems.join(", ")}`);

    const notes: string[] = [];
    const preparedCap = BigInt(String(prepared.maxFeePerGas ?? prepared.gasPrice ?? "0"));
    const signedCap = tx.maxFeePerGas ?? tx.gasPrice ?? 0n;
    if (preparedCap > 0n && signedCap > preparedCap * 2n) throw new SignedTxError("mismatch", "Signed fee cap is more than double the reviewed fee");
    // Worst case the user can pay = gas limit × fee cap; never more than double what was reviewed.
    if (preparedGas > 0n && preparedCap > 0n && signedGas * signedCap > preparedGas * preparedCap * 2n)
      throw new SignedTxError("mismatch", "Signed maximum network fee is more than double the reviewed one");
    if (signedCap > preparedCap) notes.push("Wallet raised the fee cap above the reviewed estimate");
    return { hash: keccak256(signed as Hex), from: lower(signer), nonce: tx.nonce !== undefined ? BigInt(tx.nonce) : undefined, notes };
  }

  /** For wallets that broadcast themselves (eth_sendTransaction): read the tx back and compare. */
  async fetchTransaction(network: NetworkRef, hash: string) {
    return this.rpc(network, async (c) => {
      try {
        const tx = await c.getTransaction({ hash: hash as Hex });
        return { from: lower(tx.from), to: tx.to ? lower(tx.to) : null, value: tx.value, data: tx.input, chainId: tx.chainId ?? network.chainId, nonce: BigInt(tx.nonce), type: tx.type };
      } catch (err) {
        if (err instanceof TransactionNotFoundError) return null;
        throw err;
      }
    });
  }

  async broadcast(network: NetworkRef, signed: string): Promise<string> {
    return this.rpc(network, async (c) => {
      try {
        return await c.sendRawTransaction({ serializedTransaction: signed as Hex });
      } catch (err) {
        if (err instanceof RpcUnavailableError) throw err;
        const msg = `${(err as Error).message ?? ""} ${(err as { details?: string }).details ?? ""}`.toLowerCase();
        if (isTransportFailure(err)) throw err;
        const code = msg.includes("nonce too low")
          ? "NONCE_TOO_LOW"
          : msg.includes("insufficient funds")
            ? "INSUFFICIENT_FUNDS"
            : msg.includes("underpriced")
              ? "FEE_TOO_LOW"
              : msg.includes("already known")
                ? "ALREADY_KNOWN"
                : "REJECTED";
        if (code === "ALREADY_KNOWN") return keccak256(signed as Hex);
        throw new BroadcastRejectedError(code, "The network rejected this transaction");
      }
    });
  }

  async getStatus(network: NetworkRef, tx: { hash: string; from: string; nonce: bigint | null; submittedAt: Date }): Promise<ChainTxStatus> {
    return this.rpc(network, async (c) => {
      try {
        const receipt = await c.getTransactionReceipt({ hash: tx.hash as Hex });
        const latest = await c.getBlockNumber({ cacheTime: 0 });
        let confirmations = Math.max(Number(latest - receipt.blockNumber + 1n), 0);
        if (confirmations >= network.requiredConfirmations && !(await this.receiptAgreed(network, tx.hash, receipt.blockHash, receipt.status)))
          confirmations = network.requiredConfirmations - 1; // hold just below final until providers agree
        const l1Fee = (receipt as { l1Fee?: bigint | null }).l1Fee ?? 0n;
        return {
          state: "included",
          success: receipt.status === "success",
          blockNumber: receipt.blockNumber,
          confirmations,
          feeBase: receipt.gasUsed * receipt.effectiveGasPrice + (l1Fee ?? 0n),
        };
      } catch (err) {
        if (!(err instanceof TransactionReceiptNotFoundError)) throw err;
      }
      try {
        await c.getTransaction({ hash: tx.hash as Hex });
        return { state: "pending" };
      } catch (err) {
        if (!(err instanceof TransactionNotFoundError)) throw err;
      }
      // Not in the mempool or the chain, as far as this provider knows.
      if (tx.nonce !== null) {
        const address = getAddress(tx.from);
        const mined = BigInt(await c.getTransactionCount({ address, blockTag: "latest" }));
        if (mined > tx.nonce) {
          // Another transaction used our nonce. That is final only once that transaction is at the
          // required depth (until then a reorganisation can still bring ours back), and only if no
          // provider has a receipt for ours: a lagging or load-balanced provider can miss a receipt
          // the network already has, and calling a sent transfer "dropped" tells the user no funds
          // left their wallet.
          const latest = await c.getBlockNumber({ cacheTime: 0 });
          const finalBlock = latest - BigInt(network.requiredConfirmations) + 1n;
          if (finalBlock < 0n) return { state: "not_found" };
          const minedAtFinal = BigInt(await c.getTransactionCount({ address, blockNumber: finalBlock }));
          if (minedAtFinal <= tx.nonce) return { state: "not_found" };
          if (!(await this.receiptAbsentEverywhere(network, tx.hash))) return { state: "pending" };
          return { state: "dropped", reason: "Nonce used by a different transaction (replaced or cancelled)" };
        }
      }
      if (Date.now() - tx.submittedAt.getTime() > DROP_AFTER_MS) return { state: "dropped", reason: "Not seen by the network for 30 minutes" };
      return { state: "not_found" };
    });
  }

  async health(network: NetworkRef): Promise<NetworkHealth> {
    const t = Date.now();
    try {
      const latestBlock = await this.rpc(network, (c) => c.getBlockNumber({ cacheTime: 0 }));
      return { ok: true, latestBlock, latencyMs: Date.now() - t, ...this.providerReport(network) };
    } catch (err) {
      return { ok: false, latestBlock: null, latencyMs: null, error: err instanceof RpcUnavailableError ? "RPC unavailable" : "RPC error", ...this.providerReport(network) };
    }
  }

  /** Passive per-network provider statistics of the pools created so far (no RPC calls). */
  poolStats(): PoolReport[] {
    return [...this.pools].map(([networkId, pool]) => ({ networkId, providers: pool.stats(), quorumCapable: pool.size >= 2, disagreements: pool.disagreements }));
  }

  private providerReport(network: NetworkRef) {
    if (this.clientFactory || !this.rpcUrls[network.id]?.length) return {};
    const pool = this.pool(network);
    return { providers: pool.stats(), quorumCapable: pool.size >= 2 };
  }
}
