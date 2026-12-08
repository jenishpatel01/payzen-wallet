import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  toFunctionSelector as encodeFunctionSelector,
  erc20Abi,
  HttpRequestError,
  keccak256,
  numberToHex,
  parseTransaction,
  toHex,
  recoverTransactionAddress,
  type Hex,
  type PublicClient,
} from "viem";
import { sepolia, baseSepolia } from "viem/chains";
import { nftOperatorAbi, permit2Abi, PERMIT2_ADDRESS } from "../../src/modules/chains/approvals-abi.js";
import type { NetworkRef } from "../../src/modules/chains/chain.types.js";

interface StoredTx {
  hash: Hex;
  from: string;
  to: string | null;
  value: bigint;
  input: Hex;
  nonce: number;
  chainId: number;
  receipt?: { blockNumber: bigint; status: "0x1" | "0x0"; gasUsed: bigint; effectiveGasPrice: bigint };
}

/**
 * In-memory EVM JSON-RPC node for tests. Plugged into viem through the
 * `custom` transport, so the production EvmAdapter code runs unchanged
 * (ABI encoding, signature recovery, fee maths, receipt handling).
 */
export class FakeEvm {
  block = 1_000n;
  baseFee = 1_000_000_000n; // 1 gwei
  tip = 100_000_000n; // 0.1 gwei
  native = new Map<string, bigint>();
  tokens = new Map<string, Map<string, bigint>>();
  allowances = new Map<string, bigint>(); // token:owner:spender
  nonces = new Map<string, number>();
  /** Mined nonce after each inclusion, so the nonce can be read at a past block. */
  nonceHistory: { block: bigint; from: string; nonce: number }[] = [];
  code = new Set<string>();
  txs = new Map<string, StoredTx>();
  approvalLogs: { token: string; owner: string; spender: string; block: bigint }[] = [];
  /** ERC-721 single-token Approval logs (4 topics): must not be read as ERC-20 allowances. */
  nftTokenApprovalLogs: { collection: string; owner: string; approved: string; tokenId: bigint; block: bigint }[] = [];
  operatorLogs: { collection: string; owner: string; operator: string; approved: boolean; block: bigint }[] = [];
  operatorApprovals = new Set<string>(); // collection:owner:operator
  permit2Logs: { owner: string; token: string; spender: string; amount: bigint; expiration: number; block: bigint }[] = [];
  permit2Allowances = new Map<string, { amount: bigint; expiration: number }>(); // owner:token:spender
  tokenMeta = new Map<string, { symbol: string; name: string; decimals: number }>();
  /** Per-height block hashes; replace one to simulate a reorganisation. */
  blockHashes = new Map<bigint, Hex>();
  transferLogs: { token: string; from: string; to: string; value: bigint; block: bigint; txHash: Hex; logIndex: number }[] = [];
  /** When true every call fails like an unreachable provider. */
  down = false;
  /** Next sendRawTransaction rejects with this node error message. */
  rejectNext: string | null = null;
  /** When set, eth_getLogs fails with this error: a provider that refuses the query. */
  logsError: Error | null = null;
  calls: string[] = [];

  constructor(readonly chainId: number) {}

  setNative(addr: string, wei: bigint) {
    this.native.set(addr.toLowerCase(), wei);
  }
  setToken(token: string, addr: string, amount: bigint) {
    const t = token.toLowerCase();
    if (!this.tokens.has(t)) this.tokens.set(t, new Map());
    this.tokens.get(t)!.set(addr.toLowerCase(), amount);
    this.code.add(t);
  }
  hashOf(n: bigint): Hex {
    return this.blockHashes.get(n) ?? (`0x${n.toString(16).padStart(64, "0")}` as Hex);
  }

  /** A native transfer from outside PAYZEN, mined in the next block. */
  externalNative(from: string, to: string, value: bigint, ok = true) {
    const hash = keccak256(toHex(`native:${from}:${to}:${value}:${this.txs.size}`));
    this.mine();
    this.txs.set(hash, { hash, from: from.toLowerCase(), to: to.toLowerCase(), value, input: "0x", nonce: 0, chainId: this.chainId, receipt: { blockNumber: this.block, status: ok ? "0x1" : "0x0", gasUsed: 21_000n, effectiveGasPrice: this.baseFee } });
    return hash;
  }

  /** A token transfer from outside PAYZEN (Transfer log), mined in the next block. */
  externalToken(token: string, from: string, to: string, value: bigint) {
    const txHash = keccak256(toHex(`token:${token}:${from}:${to}:${value}:${this.transferLogs.length}`));
    this.mine();
    this.transferLogs.push({ token: token.toLowerCase(), from: from.toLowerCase(), to: to.toLowerCase(), value, block: this.block, txHash, logIndex: 0 });
    return txHash;
  }

  /** A token contract with metadata (no balances). */
  addToken(token: string, meta: { symbol: string; name: string; decimals: number }) {
    this.tokenMeta.set(token.toLowerCase(), meta);
    this.code.add(token.toLowerCase());
  }
    mine(n = 1) {
    this.block += BigInt(n);
  }
  /** Includes a broadcast tx in the next block. */
  include(hash: string, ok = true) {
    const tx = this.txs.get(hash.toLowerCase());
    if (!tx) throw new Error(`unknown tx ${hash}`);
    this.mine();
    tx.receipt = { blockNumber: this.block, status: ok ? "0x1" : "0x0", gasUsed: 21_000n, effectiveGasPrice: this.baseFee + this.tip };
    this.nonces.set(tx.from, Math.max(this.nonces.get(tx.from) ?? 0, tx.nonce + 1));
    this.nonceHistory.push({ block: this.block, from: tx.from, nonce: this.nonces.get(tx.from)! });
    // A mined nonce evicts every other pending transaction that used it, as real mempools do.
    for (const [h, other] of this.txs) if (other !== tx && other.from === tx.from && other.nonce === tx.nonce && !other.receipt) this.txs.delete(h);
  }

  /** Mined nonce of an address as of a past block (eth_getTransactionCount at a block number). */
  private nonceAt(addr: string, block: bigint) {
    const seen = this.nonceHistory.filter((e) => e.from === addr);
    if (!seen.length) return this.nonces.get(addr) ?? 0;
    return seen.filter((e) => e.block <= block).reduce((n, e) => Math.max(n, e.nonce), 0);
  }

  client(network: NetworkRef): PublicClient {
    const chain = network.chainId === baseSepolia.id ? baseSepolia : sepolia;
    return createPublicClient({ chain, transport: custom({ request: (a) => this.request(a as { method: string; params?: unknown[] }) }, { retryCount: 0 }) }) as PublicClient;
  }

  private txJson(t: StoredTx) {
    return {
      hash: t.hash,
      from: t.from,
      to: t.to,
      value: numberToHex(t.value),
      input: t.input,
      nonce: numberToHex(t.nonce),
      chainId: numberToHex(t.chainId),
      gas: numberToHex(21_000),
      gasPrice: numberToHex(this.baseFee + this.tip),
      maxFeePerGas: numberToHex(this.baseFee * 2n + this.tip),
      maxPriorityFeePerGas: numberToHex(this.tip),
      type: "0x2",
      blockHash: t.receipt ? `0x${"11".repeat(32)}` : null,
      blockNumber: t.receipt ? numberToHex(t.receipt.blockNumber) : null,
      transactionIndex: t.receipt ? "0x0" : null,
      v: "0x0",
      r: `0x${"22".repeat(32)}`,
      s: `0x${"33".repeat(32)}`,
      yParity: "0x0",
      accessList: [],
    };
  }

  async request({ method, params = [] }: { method: string; params?: unknown[] }): Promise<unknown> {
    this.calls.push(method);
    if (this.down) throw new HttpRequestError({ url: "https://rpc.invalid", status: 503, body: { method } });
    const p = params as unknown[];
    switch (method) {
      case "eth_chainId":
        return numberToHex(this.chainId);
      case "eth_blockNumber":
        return numberToHex(this.block);
      case "eth_getBalance":
        return numberToHex(this.native.get(String(p[0]).toLowerCase()) ?? 0n);
      case "eth_getCode":
        return this.code.has(String(p[0]).toLowerCase()) ? "0x6080" : "0x";
      case "eth_getTransactionCount": {
        // "pending" counts broadcast-but-unmined transactions, like a real node's mempool view.
        const addr = String(p[0]).toLowerCase();
        const mined = this.nonces.get(addr) ?? 0;
        if (typeof p[1] === "string" && p[1].startsWith("0x")) return numberToHex(this.nonceAt(addr, BigInt(p[1])));
        if (p[1] !== "pending") return numberToHex(mined);
        const pending = [...this.txs.values()].filter((t) => t.from === addr && !t.receipt).map((t) => t.nonce + 1);
        return numberToHex(Math.max(mined, ...pending));
      }
      case "eth_estimateGas": {
        const call = p[0] as { from: string; to: string; value?: Hex; data?: Hex };
        const value = call.value ? BigInt(call.value) : 0n;
        if (value > (this.native.get(call.from.toLowerCase()) ?? 0n)) throw Object.assign(new Error("insufficient funds for transfer"), { code: -32000 });
        return numberToHex(call.data && call.data !== "0x" ? 52_000 : 21_000);
      }
      case "eth_feeHistory": {
        const n = Number(BigInt(p[0] as string));
        return {
          oldestBlock: numberToHex(this.block - BigInt(n) + 1n),
          baseFeePerGas: Array.from({ length: n + 1 }, () => numberToHex(this.baseFee)),
          gasUsedRatio: Array.from({ length: n }, () => 0.5),
          reward: Array.from({ length: n }, () => [numberToHex(this.tip / 2n), numberToHex(this.tip), numberToHex(this.tip * 3n)]),
        };
      }
      case "eth_gasPrice":
        return numberToHex(this.baseFee + this.tip);
      case "eth_maxPriorityFeePerGas":
        return numberToHex(this.tip);
      case "eth_getBlockByNumber": {
        const n = p[0] === "latest" || p[0] === undefined ? this.block : BigInt(p[0] as string);
        if (n > this.block) return null;
        const full = p[1] === true;
        const inBlock = [...this.txs.values()].filter((t) => t.receipt?.blockNumber === n);
        return {
          number: numberToHex(n),
          hash: this.hashOf(n),
          parentHash: this.hashOf(n - 1n),
          baseFeePerGas: numberToHex(this.baseFee),
          timestamp: numberToHex(1_800_000_000n + n),
          gasLimit: numberToHex(30_000_000),
          gasUsed: "0x0",
          transactions: full ? inBlock.map((t) => ({ ...this.txJson(t), blockHash: this.hashOf(n), blockNumber: numberToHex(n) })) : inBlock.map((t) => t.hash),
        };
      }
      case "eth_call": {
        const call = p[0] as { to: string; data: Hex };
        const token = call.to.toLowerCase();
        const selector = call.data.slice(0, 10);
        if (token === PERMIT2_ADDRESS) {
          const d = decodeFunctionData({ abi: permit2Abi, data: call.data });
          if (d.functionName !== "allowance") throw Object.assign(new Error("execution reverted"), { code: 3 });
          const [owner, tok, spender] = (d.args as readonly string[]).map((x) => x.toLowerCase());
          const a = this.permit2Allowances.get(`${owner}:${tok}:${spender}`) ?? { amount: 0n, expiration: 0 };
          return encodeAbiParameters([{ type: "uint160" }, { type: "uint48" }, { type: "uint48" }], [a.amount, a.expiration, 0]);
        }
        if (selector === encodeFunctionSelector("isApprovedForAll(address,address)")) {
          const d = decodeFunctionData({ abi: nftOperatorAbi, data: call.data });
          const [owner, operator] = (d.args as readonly string[]).map((x) => x.toLowerCase());
          return encodeAbiParameters([{ type: "bool" }], [this.operatorApprovals.has(`${token}:${owner}:${operator}`)]);
        }
        const d = decodeFunctionData({ abi: erc20Abi, data: call.data });
        if (d.functionName === "balanceOf") {
          const owner = String(d.args[0]).toLowerCase();
          return encodeAbiParameters([{ type: "uint256" }], [this.tokens.get(token)?.get(owner) ?? 0n]);
        }
        if (d.functionName === "allowance") {
          const [owner, spender] = d.args as [string, string];
          return encodeAbiParameters([{ type: "uint256" }], [this.allowances.get(`${token}:${owner.toLowerCase()}:${spender.toLowerCase()}`) ?? 0n]);
        }
        const meta = this.tokenMeta.get(token);
        if (meta && d.functionName === "symbol") return encodeAbiParameters([{ type: "string" }], [meta.symbol]);
        if (meta && d.functionName === "name") return encodeAbiParameters([{ type: "string" }], [meta.name]);
        if (meta && d.functionName === "decimals") return encodeAbiParameters([{ type: "uint8" }], [meta.decimals]);
        if (!this.code.has(token)) return "0x";
        throw Object.assign(new Error("execution reverted"), { code: 3 });
      }
      case "eth_getLogs": {
        if (this.logsError) throw this.logsError;
        const filter = p[0] as { fromBlock: Hex; toBlock: Hex; address?: Hex | Hex[]; topics?: (Hex | Hex[] | null)[] };
        const from = BigInt(filter.fromBlock);
        const to = BigInt(filter.toBlock);
        const [transferTopic] = encodeEventTopics({ abi: erc20Abi, eventName: "Transfer" });
        if (String(filter.topics?.[0]).toLowerCase() === transferTopic) {
          const addrs = ([] as Hex[]).concat(filter.address ?? []).map((a) => a.toLowerCase());
          const toTopics = ([] as Hex[]).concat((filter.topics?.[2] as Hex | Hex[] | null) ?? []).map((t) => t.toLowerCase());
          return this.transferLogs
            .filter((l) => l.block >= from && l.block <= to && (!addrs.length || addrs.includes(l.token)))
            .map((l) => ({
              address: l.token,
              topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from: l.from as Hex, to: l.to as Hex } }),
              data: encodeAbiParameters([{ type: "uint256" }], [l.value]),
              blockNumber: numberToHex(l.block),
              blockHash: this.hashOf(l.block),
              transactionHash: l.txHash,
              transactionIndex: "0x0",
              logIndex: numberToHex(l.logIndex),
              removed: false,
            }))
            .filter((l) => !toTopics.length || toTopics.includes(String(l.topics[2]).toLowerCase()));
        }
        const ownerTopic = (filter.topics?.[1] as Hex | null | undefined)?.toLowerCase();
        const topic0 = String(filter.topics?.[0] ?? "").toLowerCase();
        const logMeta = (block: bigint, i: number) => ({ blockNumber: numberToHex(block), transactionHash: `0x${"55".repeat(32)}`, transactionIndex: "0x0", blockHash: `0x${"66".repeat(32)}`, logIndex: numberToHex(i), removed: false });
        const [operatorTopic] = encodeEventTopics({ abi: nftOperatorAbi, eventName: "ApprovalForAll" });
        if (topic0 === operatorTopic) {
          return this.operatorLogs
            .filter((l) => l.block >= from && l.block <= to)
            .map((l, i) => ({ address: l.collection, topics: encodeEventTopics({ abi: nftOperatorAbi, eventName: "ApprovalForAll", args: { owner: l.owner as Hex, operator: l.operator as Hex } }), data: encodeAbiParameters([{ type: "bool" }], [l.approved]), ...logMeta(l.block, i) }))
            .filter((l) => !ownerTopic || String(l.topics[1] ?? "").toLowerCase() === ownerTopic);
        }
        const [p2Approval] = encodeEventTopics({ abi: permit2Abi, eventName: "Approval" });
        const [p2Permit] = encodeEventTopics({ abi: permit2Abi, eventName: "Permit" });
        if (topic0 === p2Approval || topic0 === p2Permit) {
          const addrs = ([] as Hex[]).concat(filter.address ?? []).map((a) => a.toLowerCase());
          if (addrs.length && !addrs.includes(PERMIT2_ADDRESS)) return [];
          return this.permit2Logs
            .filter((l) => l.block >= from && l.block <= to)
            .map((l, i) =>
              topic0 === p2Approval
                ? { address: PERMIT2_ADDRESS, topics: encodeEventTopics({ abi: permit2Abi, eventName: "Approval", args: { owner: l.owner as Hex, token: l.token as Hex, spender: l.spender as Hex } }), data: encodeAbiParameters([{ type: "uint160" }, { type: "uint48" }], [l.amount, l.expiration]), ...logMeta(l.block, i) }
                : null,
            )
            .filter((l): l is NonNullable<typeof l> => l !== null && (!ownerTopic || String(l.topics[1] ?? "").toLowerCase() === ownerTopic));
        }
        const nftApprovals = this.nftTokenApprovalLogs
          .filter((l) => l.block >= from && l.block <= to)
          .map((l, i) => ({
            address: l.collection,
            topics: [...encodeEventTopics({ abi: erc20Abi, eventName: "Approval", args: { owner: l.owner as Hex, spender: l.approved as Hex } }), numberToHex(l.tokenId, { size: 32 })],
            data: "0x",
            ...logMeta(l.block, 100 + i),
          }));
        return [...this.approvalLogs
          .filter((l) => l.block >= from && l.block <= to)
          .map((l, i) => {
            const topics = encodeEventTopics({ abi: erc20Abi, eventName: "Approval", args: { owner: l.owner as Hex, spender: l.spender as Hex } });
            return { address: l.token, topics, data: encodeAbiParameters([{ type: "uint256" }], [1n]), blockNumber: numberToHex(l.block), transactionHash: `0x${"55".repeat(32)}`, transactionIndex: "0x0", blockHash: `0x${"66".repeat(32)}`, logIndex: numberToHex(i), removed: false };
          }), ...nftApprovals]
          .filter((l) => !ownerTopic || String(l.topics[1] ?? "").toLowerCase() === ownerTopic);
      }
      case "eth_sendRawTransaction": {
        const raw = p[0] as Hex;
        if (this.rejectNext) {
          const msg = this.rejectNext;
          this.rejectNext = null;
          throw Object.assign(new Error(msg), { code: -32000 });
        }
        const parsed = parseTransaction(raw);
        const from = (await recoverTransactionAddress({ serializedTransaction: raw as never })).toLowerCase();
        const hash = keccak256(raw);
        this.txs.set(hash, { hash, from, to: parsed.to?.toLowerCase() ?? null, value: parsed.value ?? 0n, input: parsed.data ?? "0x", nonce: parsed.nonce ?? 0, chainId: parsed.chainId ?? this.chainId });
        return hash;
      }
      case "eth_getTransactionByHash": {
        const t = this.txs.get(String(p[0]).toLowerCase());
        return t ? this.txJson(t) : null;
      }
      case "eth_getTransactionReceipt": {
        const t = this.txs.get(String(p[0]).toLowerCase());
        if (!t?.receipt) return null;
        return {
          transactionHash: t.hash,
          transactionIndex: "0x0",
          blockHash: `0x${"11".repeat(32)}`,
          blockNumber: numberToHex(t.receipt.blockNumber),
          from: t.from,
          to: t.to,
          cumulativeGasUsed: numberToHex(t.receipt.gasUsed),
          gasUsed: numberToHex(t.receipt.gasUsed),
          effectiveGasPrice: numberToHex(t.receipt.effectiveGasPrice),
          contractAddress: null,
          logs: [],
          logsBloom: `0x${"00".repeat(256)}`,
          status: t.receipt.status,
          type: "0x2",
        };
      }
      default:
        throw new Error(`FakeEvm: ${method} not implemented`);
    }
  }

  /** Records a broadcast that happened outside PAYZEN (wallet eth_sendTransaction). */
  async externalBroadcast(raw: Hex) {
    return (await this.request({ method: "eth_sendRawTransaction", params: [raw] })) as Hex;
  }
}
