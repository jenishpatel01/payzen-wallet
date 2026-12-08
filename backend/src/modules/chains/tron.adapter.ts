import { Logger } from "@nestjs/common";
import { TronWeb, utils as tw } from "tronweb";
import { decodeAbiParameters, encodeAbiParameters, type Hex } from "viem";
import {
  BroadcastRejectedError,
  RpcUnavailableError,
  SignedTxError,
  type AssetRef,
  type Balance,
  type ChainAdapter,
  type ChainTxStatus,
  type FeeEstimate,
  type FeeOption,
  type NetworkHealth,
  type PoolReport,
  type NetworkRef,
  type ObservedTransfer,
  type PreparedTx,
  type TransferRequest,
  type VerifiedSignedTx,
} from "./chain.types.js";
import { networkDefinition } from "./network-registry.js";
import { EndpointIdentityError, endpointLabel, InconsistentRpcError, ProviderPool, type PoolOptions } from "./rpc/provider-pool.js";
import { isRetryableTronError, tronHttp, type TronRequest } from "./tron/tron-http.js";

/**
 * TRON adapter (TRX and TRC-20), testnet only.
 *
 * Library: TronWeb 6 (TRON DAO) for the address codec, protobuf encoding and
 * decoding, transaction ids and signature recovery. Network calls go through
 * the provider pool to full-node HTTP endpoints (`RPC_URLS_<ID>`).
 *
 * Security model, same as EVM/Solana:
 *  - Transactions are BUILT LOCALLY from a recent reference block. A node is
 *    never asked to build one, so it can't slip in a different recipient or
 *    amount. The encoding is decoded back and checked before it's returned.
 *  - The signed transaction must carry exactly the prepared `raw_data_hex`
 *    bytes; its id is recomputed (sha256) and the signature must recover to the
 *    sending account. The exact signed bytes are broadcast (`broadcasthex`),
 *    with no JSON re-encoding in between.
 *  - TRON has no nonces: replay is bounded by the transaction's own expiration
 *    (set to match the intent lifetime) and TaPoS reference block, and the
 *    network rejects a duplicate id.
 */

const { txJsonToPb, txPbToRawDataHex, txPbToTxID } = tw.transaction;

/** Matches the intent lifetime in TransactionsService. */
export const TRON_EXPIRATION_MS = 10 * 60_000;
/** Signature (65 bytes) + protobuf framing + the result space the network reserves per transaction. */
const BANDWIDTH_OVERHEAD_BYTES = 65 + 5 + 64;
const TRANSFER_SELECTOR = "a9059cbb";
const MAX_SIGNED_JSON = 64 * 1024;
/** Energy safety margin over the simulation for the fee limit. */
const ENERGY_MARGIN_PCT = 130n;
const PARAMS_TTL_MS = 10 * 60_000;
const DROP_AFTER_MS = 30 * 60_000;

const BASE58_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
/** keccak256("Transfer(address,address,uint256)") without 0x, as TRON logs carry topics */
const TRANSFER_TOPIC = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** Base58 TRON address → 21-byte hex with the 0x41 prefix, lower-case. */
export const tronHex = (base58: string) => TronWeb.address.toHex(base58).toLowerCase();
/** 21-byte 41-prefixed hex → base58. */
export const tronBase58 = (hex: string) => TronWeb.address.fromHex(hex.toLowerCase().startsWith("41") ? hex : `41${hex}`);
/** 41-prefixed hex → the 20-byte EVM-style form used inside ABI words and event topics. */
const evmWord = (hex41: string) => `0x${hex41.toLowerCase().replace(/^0x/, "").slice(2)}` as Hex;

export class TronSimulationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TronSimulationError";
  }
}

interface ChainParams {
  bandwidthPrice: bigint;
  energyPrice: bigint;
  createAccountBandwidthFee: bigint;
  createAccountFee: bigint;
  maxFeeLimit: bigint;
  fetchedAt: number;
}

interface TronBlockHeader {
  number: number;
  id: string;
  timestamp: number;
}

export interface TronTxInfo {
  id?: string;
  blockNumber?: number;
  fee?: number;
  result?: string;
  resMessage?: string;
  receipt?: { result?: string };
  log?: { address: string; topics: string[]; data: string }[];
}

interface SignedTronTx {
  txID?: string;
  raw_data_hex: string;
  signature: string[];
}

export class TronAdapter implements ChainAdapter {
  readonly family = "TRON" as const;
  private readonly log = new Logger("TronAdapter");
  private readonly pools = new Map<string, ProviderPool<TronRequest>>();
  private readonly params = new Map<string, ChainParams>();

  constructor(
    private readonly rpcUrls: Record<string, string[]>,
    private readonly timeoutMs: number,
    private readonly options: {
      apiKey?: string;
      /** Tests: replaces the HTTP client of each endpoint */
      requestFactory?: (network: NetworkRef, url: string) => TronRequest;
      pool?: Partial<Omit<PoolOptions<TronRequest>, "timeoutMs" | "isRetryable" | "verifyIdentity">>;
      now?: () => number;
    } = {},
  ) {}

  private now() {
    return this.options.now?.() ?? Date.now();
  }

  // ── Addresses and hashes ─────────────────────────────────────────────────

  /** Base58check addresses only ("T…"); hex forms are accepted nowhere in the API. */
  normaliseAddress(address: string): string | null {
    const a = address.trim();
    return BASE58_ADDRESS.test(a) && tw.crypto.isAddressValid(a) ? a : null;
  }

  normaliseTxHash(hash: string): string | null {
    const h = hash.trim().replace(/^0x/i, "");
    return /^[0-9a-fA-F]{64}$/.test(h) ? h.toLowerCase() : null;
  }

  // ── Transport ────────────────────────────────────────────────────────────

  pool(network: NetworkRef): ProviderPool<TronRequest> {
    const cached = this.pools.get(network.id);
    if (cached) return cached;
    const urls = this.rpcUrls[network.id];
    if (!urls?.length) throw new RpcUnavailableError(network.id, new Error("No RPC URL configured"));
    const genesis = networkDefinition(network.id)?.genesisHash;
    const pool = new ProviderPool<TronRequest>(
      network.id,
      urls.map((url) => ({ label: endpointLabel(url), client: this.options.requestFactory?.(network, url) ?? tronHttp(url, this.options.apiKey) })),
      {
        ...this.options.pool,
        timeoutMs: this.timeoutMs,
        isRetryable: isRetryableTronError,
        verifyIdentity: genesis
          ? async (req, signal) => {
              const b = (await req("/wallet/getblockbynum", { num: 0 }, signal)) as { blockID?: string };
              if (b.blockID?.toLowerCase() !== genesis.toLowerCase()) throw new EndpointIdentityError(`endpoint serves genesis ${b.blockID ?? "unknown"}, expected ${genesis}`);
            }
          : undefined,
      },
    );
    this.pools.set(network.id, pool);
    return pool;
  }

  private call<T>(network: NetworkRef, path: string, body: Record<string, unknown>, opts: { failoverOnly?: boolean } = {}): Promise<T> {
    return this.pool(network).run((req, signal) => req(path, body, signal) as Promise<T>, opts);
  }

  async latestBlock(network: NetworkRef): Promise<TronBlockHeader> {
    const b = await this.call<{ blockID: string; block_header: { raw_data: { number: number; timestamp: number } } }>(network, "/wallet/getblock", { detail: false });
    return { number: b.block_header.raw_data.number, id: b.blockID, timestamp: b.block_header.raw_data.timestamp };
  }

  private async chainParams(network: NetworkRef): Promise<ChainParams> {
    const cached = this.params.get(network.id);
    if (cached && this.now() - cached.fetchedAt < PARAMS_TTL_MS) return cached;
    const r = await this.call<{ chainParameter: { key: string; value?: number }[] }>(network, "/wallet/getchainparameters", {});
    const get = (k: string, fallback: number) => BigInt(r.chainParameter.find((p) => p.key === k)?.value ?? fallback);
    const params: ChainParams = {
      bandwidthPrice: get("getTransactionFee", 1000),
      energyPrice: get("getEnergyFee", 420),
      createAccountBandwidthFee: get("getCreateAccountFee", 100_000),
      createAccountFee: get("getCreateNewAccountFeeInSystemContract", 1_000_000),
      maxFeeLimit: get("getMaxFeeLimit", 15_000_000_000),
      fetchedAt: this.now(),
    };
    this.params.set(network.id, params);
    return params;
  }

  // ── Reads ────────────────────────────────────────────────────────────────

  /**
   * TRON full nodes serve current state only (no historical reads), so the
   * block number is read just before the balance: the value is at that block or later.
   */
  async getBalance(network: NetworkRef, asset: AssetRef, owner: string): Promise<Balance> {
    const head = await this.latestBlock(network);
    if (asset.kind === "NATIVE") {
      const a = await this.call<{ balance?: number }>(network, "/wallet/getaccount", { address: owner, visible: true });
      return { value: BigInt(a.balance ?? 0), atBlock: BigInt(head.number) };
    }
    const word = encodeAbiParameters([{ type: "address" }], [evmWord(tronHex(owner))]).slice(2);
    const value = await this.constantUint(network, asset.contractAddress!, owner, "balanceOf(address)", word);
    return { value, atBlock: BigInt(head.number) };
  }

  private async constantCall(network: NetworkRef, contract: string, owner: string, selector: string, parameter = "") {
    const r = await this.call<{ result?: { result?: boolean; message?: string }; constant_result?: string[]; energy_used?: number; energy_penalty?: number }>(
      network,
      "/wallet/triggerconstantcontract",
      { owner_address: owner, contract_address: contract, function_selector: selector, parameter, visible: true },
    );
    if (!r.result?.result || !r.constant_result?.[0]) throw new TronSimulationError(`${selector} failed on ${contract}`);
    return r;
  }

  private async constantUint(network: NetworkRef, contract: string, owner: string, selector: string, parameter = "") {
    const r = await this.constantCall(network, contract, owner, selector, parameter);
    return BigInt(`0x${r.constant_result![0]!.slice(0, 64) || "0"}`);
  }

  /** Token metadata straight from the contract (used by the token registry; user input is never trusted). */
  async readTokenMetadata(network: NetworkRef, contract: string) {
    const code = await this.call<{ bytecode?: string; contract_address?: string }>(network, "/wallet/getcontract", { value: contract, visible: true });
    if (!code.bytecode) return { isContract: false as const };
    const str = async (selector: string) => {
      const r = await this.constantCall(network, contract, contract, selector).catch(() => null);
      if (!r) return null;
      try {
        return decodeAbiParameters([{ type: "string" }], `0x${r.constant_result![0]}`)[0];
      } catch {
        return null;
      }
    };
    const decimals = await this.constantUint(network, contract, contract, "decimals()").catch(() => null);
    return { isContract: true as const, symbol: await str("symbol()"), name: await str("name()"), decimals: decimals === null ? null : Number(decimals) };
  }

  async isContract(network: NetworkRef, address: string) {
    const code = await this.call<{ bytecode?: string }>(network, "/wallet/getcontract", { value: address, visible: true });
    return !!code.bytecode;
  }

  // ── Prepare ──────────────────────────────────────────────────────────────

  async prepareTransfer(network: NetworkRef, req: TransferRequest): Promise<PreparedTx> {
    const [head, params, resources] = await Promise.all([
      this.latestBlock(network),
      this.chainParams(network),
      this.call<{ freeNetLimit?: number; freeNetUsed?: number; NetLimit?: number; NetUsed?: number; EnergyLimit?: number; EnergyUsed?: number }>(network, "/wallet/getaccountresource", { address: req.from, visible: true }),
    ]);
    const owner = tronHex(req.from);
    const now = head.timestamp;
    const base = {
      ref_block_bytes: head.number.toString(16).padStart(16, "0").slice(12, 16),
      ref_block_hash: head.id.slice(16, 32),
      expiration: now + TRON_EXPIRATION_MS,
      timestamp: now,
    };

    const extras: FeeEstimate["extras"] = [];
    let energyNeeded = 0n;
    let feeLimit: bigint | null = null;
    let raw: Record<string, unknown>;
    if (req.asset.kind === "NATIVE") {
      raw = {
        contract: [{ parameter: { value: { owner_address: owner, to_address: tronHex(req.to), amount: Number(req.amount) }, type_url: "type.googleapis.com/protocol.TransferContract" }, type: "TransferContract" }],
        ...base,
      };
      if (req.amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new TronSimulationError("Amount too large for a single TRX transfer");
      // Sending TRX to an address that has never been used activates it, for a fixed network fee.
      const recipient = await this.call<{ address?: string }>(network, "/wallet/getaccount", { address: req.to, visible: true });
      if (!recipient.address) extras.push({ label: "Activates the recipient's TRON account", amountBase: params.createAccountFee + params.createAccountBandwidthFee });
    } else {
      const contract = req.asset.contractAddress!;
      const args = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [evmWord(tronHex(req.to)), req.amount]).slice(2);
      const sim = await this.constantCall(network, contract, req.from, "transfer(address,uint256)", args).catch((err: unknown) => {
        throw err instanceof TronSimulationError ? new TronSimulationError("The network couldn't simulate this token transfer") : err;
      });
      const ok = sim.constant_result?.[0] ? BigInt(`0x${sim.constant_result[0].slice(0, 64) || "0"}`) : 0n;
      if (ok !== 1n) throw new TronSimulationError("The token contract refused this transfer in simulation");
      energyNeeded = BigInt((sim.energy_used ?? 0) + (sim.energy_penalty ?? 0));
      feeLimit = (energyNeeded * params.energyPrice * ENERGY_MARGIN_PCT) / 100n;
      if (feeLimit > params.maxFeeLimit) feeLimit = params.maxFeeLimit;
      raw = {
        contract: [
          {
            parameter: { value: { owner_address: owner, contract_address: tronHex(contract), data: `${TRANSFER_SELECTOR}${args}`, call_value: 0 }, type_url: "type.googleapis.com/protocol.TriggerSmartContract" },
            type: "TriggerSmartContract",
          },
        ],
        ...base,
        fee_limit: Number(feeLimit),
      };
    }

    const pb = txJsonToPb({ raw_data: raw });
    const rawHex = txPbToRawDataHex(pb).toLowerCase();
    const txID = txPbToTxID(pb).replace(/^0x/, "").toLowerCase();
    this.assertEncoding(rawHex, req, owner);

    // Fees: bandwidth (bytes) and, for TRC-20, energy. Staked or free resources are used first; the rest is burnt as TRX.
    const bytes = BigInt(rawHex.length / 2 + BANDWIDTH_OVERHEAD_BYTES);
    const freeBandwidth = BigInt(Math.max(0, (resources.freeNetLimit ?? 0) - (resources.freeNetUsed ?? 0)) + Math.max(0, (resources.NetLimit ?? 0) - (resources.NetUsed ?? 0)));
    const bandwidthBurn = freeBandwidth >= bytes ? 0n : bytes * params.bandwidthPrice;
    const freeEnergy = BigInt(Math.max(0, (resources.EnergyLimit ?? 0) - (resources.EnergyUsed ?? 0)));
    const energyBurn = energyNeeded > freeEnergy ? (energyNeeded - freeEnergy) * params.energyPrice : 0n;
    const extrasTotal = extras.reduce((t, e) => t + e.amountBase, 0n);
    const expected = bandwidthBurn + energyBurn + extrasTotal;
    // Worst case: all bandwidth burnt, plus the fee limit (the most the network may burn for energy).
    const max = bytes * params.bandwidthPrice + (feeLimit ?? 0n) + extrasTotal;
    const option = (speed: FeeOption["speed"]): FeeOption => ({
      speed,
      expectedFeeBase: expected,
      maxFeeBase: max,
      params: { type: "tron", bandwidthBytes: bytes.toString(), energy: energyNeeded.toString(), feeLimit: (feeLimit ?? 0n).toString() },
    });
    const fee: FeeEstimate = {
      options: [option("slow"), option("standard"), option("fast")],
      method: `TRON resources: ${bytes} bandwidth bytes at ${params.bandwidthPrice} sun${energyNeeded ? `, ${energyNeeded} energy (triggerconstantcontract) at ${params.energyPrice} sun` : ""}; staked/free resources used first. TRON has no fee priority, so every speed is the same.`,
      estimatedAt: new Date(this.now()).toISOString(),
      extras,
    };
    return {
      unsignedTx: { txID, raw_data: raw, raw_data_hex: rawHex, visible: false, expiration: base.expiration },
      fee,
      chosen: fee.options.find((o) => o.speed === req.speed) ?? fee.options[1]!,
    };
  }

  /** Decodes the bytes just encoded and checks they say what was requested (guards against encoder bugs). */
  private assertEncoding(rawHex: string, req: TransferRequest, ownerHex: string) {
    const native = req.asset.kind === "NATIVE";
    const decoded = tw.deserializeTx.deserializeTransaction(native ? "TransferContract" : "TriggerSmartContract", rawHex) as {
      contract: { parameter: { value: Record<string, string | number> } }[];
    };
    const v = decoded.contract[0]?.parameter.value ?? {};
    const same = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();
    const ok = native
      ? same(v.owner_address, ownerHex) && same(v.to_address, tronHex(req.to)) && BigInt(v.amount ?? -1) === req.amount
      : same(v.owner_address, ownerHex) && same(v.contract_address, tronHex(req.asset.contractAddress!)) && String(v.data).toLowerCase().startsWith(TRANSFER_SELECTOR);
    if (!ok || decoded.contract.length !== 1) throw new Error("TRON transaction encoding check failed");
  }

  // ── Incoming-transfer indexing ───────────────────────────────────────────

  async latestBlockNumber(network: NetworkRef) {
    return BigInt((await this.latestBlock(network)).number);
  }

  async canonicalBlockHash(network: NetworkRef, height: bigint): Promise<string | null> {
    const pool = this.pool(network);
    const read = async (req: TronRequest, signal: AbortSignal) => ((await req("/wallet/getblockbynum", { num: Number(height) }, signal)) as { blockID?: string }).blockID?.toLowerCase() ?? null;
    if (pool.size >= 2) return (await pool.quorum(read, (h) => String(h), 2)).value;
    return pool.run(read);
  }

  /**
   * Incoming transfers in [from, to] from full-node data only (no indexer service needed):
   * TRX from each block's TransferContract transactions, TRC-20 from the Transfer logs in
   * `gettransactioninfobyblocknum`. Node responses use 41-prefixed hex addresses.
   */
  async scanBlocks(network: NetworkRef, from: bigint, to: bigint, recipients: Set<string>, tokens: Set<string>, opts: { native: boolean }): Promise<ObservedTransfer[]> {
    if (!recipients.size || from > to) return [];
    const word = (b58: string) => tronHex(b58).slice(2);
    const recipientWords = new Map([...recipients].map((r) => [word(r), r]));
    const tokenWords = new Map([...tokens].map((t) => [word(t), t]));
    const out: ObservedTransfer[] = [];
    for (let n = from; n <= to; n++) {
      const block = await this.call<{ blockID?: string; transactions?: { txID: string; ret?: { contractRet?: string }[]; raw_data: { contract: { type: string; parameter: { value: Record<string, string | number> } }[] } }[] }>(network, "/wallet/getblockbynum", { num: Number(n) });
      if (!block.blockID) throw new RpcUnavailableError(network.id, new Error(`block ${n} not available yet`));
      const blockHash = block.blockID.toLowerCase();
      if (opts.native) {
        for (const tx of block.transactions ?? []) {
          const c = tx.raw_data.contract[0];
          if (c?.type !== "TransferContract") continue;
          const toWord = String(c.parameter.value.to_address).toLowerCase().slice(2);
          const recipient = recipientWords.get(toWord);
          if (!recipient) continue;
          out.push({ txHash: tx.txID.toLowerCase(), eventIndex: -1, blockNumber: n, blockHash, from: tronBase58(String(c.parameter.value.owner_address)), to: recipient, contract: null, amount: BigInt(c.parameter.value.amount ?? 0), success: (tx.ret?.[0]?.contractRet ?? "SUCCESS") === "SUCCESS" });
        }
      }
      if (tokenWords.size) {
        const infos = await this.call<TronTxInfo[] | Record<string, never>>(network, "/wallet/gettransactioninfobyblocknum", { num: Number(n) });
        for (const info of Array.isArray(infos) ? infos : []) {
          (info.log ?? []).forEach((log, i) => {
            if (log.topics?.[0]?.toLowerCase() !== TRANSFER_TOPIC || (log.topics?.length ?? 0) < 3) return;
            const token = tokenWords.get(log.address.toLowerCase());
            const recipient = recipientWords.get(log.topics[2]!.toLowerCase().slice(24));
            if (!token || !recipient) return;
            const success = info.result !== "FAILED" && (info.receipt?.result ?? "SUCCESS") === "SUCCESS";
            out.push({ txHash: String(info.id).toLowerCase(), eventIndex: i, blockNumber: n, blockHash, from: tronBase58(`41${log.topics[1]!.toLowerCase().slice(24)}`), to: recipient, contract: token, amount: BigInt(`0x${log.data || "0"}`), success });
          });
        }
      }
    }
    return out;
  }

  // ── Verify, broadcast, status ────────────────────────────────────────────

  private parseSigned(signed: string): SignedTronTx {
    if (signed.length > MAX_SIGNED_JSON) throw new SignedTxError("invalid", "Signed transaction is too large");
    let tx: Partial<SignedTronTx>;
    try {
      tx = JSON.parse(signed) as Partial<SignedTronTx>;
    } catch {
      throw new SignedTxError("invalid", "Signed TRON transaction must be the JSON transaction object (txID, raw_data_hex, signature)");
    }
    if (typeof tx.raw_data_hex !== "string" || !/^[0-9a-fA-F]+$/.test(tx.raw_data_hex) || !Array.isArray(tx.signature))
      throw new SignedTxError("invalid", "Signed TRON transaction is missing raw_data_hex or signature");
    return tx as SignedTronTx;
  }

  async verifySigned(_network: NetworkRef, signed: string, prepared: Record<string, unknown>, expectedFrom: string): Promise<VerifiedSignedTx> {
    const tx = this.parseSigned(signed);
    // Exactly the reviewed bytes: recipient, amount, contract, fee limit, expiration and reference block are all inside them.
    if (tx.raw_data_hex.toLowerCase() !== String(prepared.raw_data_hex).toLowerCase())
      throw new SignedTxError("mismatch", "Signed transaction does not match the reviewed one");
    const txID = tw.crypto.SHA256(tw.code.hexStr2byteArray(tx.raw_data_hex.toUpperCase()));
    const id = (typeof txID === "string" ? txID : tw.bytes.byteArray2hexStr(txID)).replace(/^0x/, "").toLowerCase();
    if (tx.txID && tx.txID.toLowerCase() !== id) throw new SignedTxError("invalid", "Transaction id does not match its contents");
    if (tx.signature.length !== 1 || !/^[0-9a-fA-F]{130}$/.test(tx.signature[0] ?? "")) throw new SignedTxError("invalid", "Expected exactly one 65-byte signature");
    let signer: string;
    try {
      signer = tronBase58(tw.crypto.ecRecover(id, tx.signature[0]!));
    } catch {
      throw new SignedTxError("invalid", "Could not recover the signer");
    }
    if (signer !== expectedFrom) throw new SignedTxError("mismatch", "The transaction was signed by a different account");
    return { hash: id, from: signer, notes: [] };
  }

  /** Wire form of a signed transaction: Transaction { raw_data = 1; repeated signature = 2 } */
  static encodeSignedHex(rawHex: string, signatures: string[]) {
    const varint = (n: number) => {
      const out: number[] = [];
      while (n > 0x7f) {
        out.push((n & 0x7f) | 0x80);
        n >>>= 7;
      }
      out.push(n);
      return out.map((b) => b.toString(16).padStart(2, "0")).join("");
    };
    const field = (tag: string, hex: string) => `${tag}${varint(hex.length / 2)}${hex}`;
    return (field("0a", rawHex) + signatures.map((s) => field("12", s)).join("")).toLowerCase();
  }

  async broadcast(network: NetworkRef, signed: string): Promise<string> {
    const tx = this.parseSigned(signed);
    const id = tw.crypto.SHA256(tw.code.hexStr2byteArray(tx.raw_data_hex.toUpperCase()));
    const txID = (typeof id === "string" ? id : tw.bytes.byteArray2hexStr(id)).replace(/^0x/, "").toLowerCase();
    const r = await this.call<{ result?: boolean; txid?: string; code?: string; message?: string }>(
      network,
      "/wallet/broadcasthex",
      { transaction: TronAdapter.encodeSignedHex(tx.raw_data_hex.toLowerCase(), tx.signature) },
      { failoverOnly: true },
    );
    if (r.result) return (r.txid ?? txID).toLowerCase();
    const message = decodeMessage(r.message);
    if (r.code === "DUP_TRANSACTION_ERROR") return txID;
    const code =
      r.code === "TRANSACTION_EXPIRATION_ERROR" || r.code === "TAPOS_ERROR"
        ? "BLOCKHASH_EXPIRED"
        : r.code === "BANDWITH_ERROR" || /balance is not sufficient|insufficient/i.test(message)
          ? "INSUFFICIENT_FUNDS"
          : "REJECTED";
    this.log.warn(`${network.id}: broadcast rejected ${r.code ?? "unknown"}`);
    throw new BroadcastRejectedError(code, "The network rejected this transaction");
  }

  async transactionInfo(network: NetworkRef, hash: string) {
    return this.call<TronTxInfo>(network, "/wallet/gettransactioninfobyid", { value: hash });
  }

  async getStatus(network: NetworkRef, tx: { hash: string; submittedAt: Date; prepared?: Record<string, unknown> }): Promise<ChainTxStatus> {
    const info = await this.transactionInfo(network, tx.hash);
    if (info.blockNumber !== undefined) {
      const head = await this.latestBlock(network);
      const success = info.result !== "FAILED" && (info.receipt?.result ?? "SUCCESS") === "SUCCESS";
      let confirmations = Math.max(head.number - info.blockNumber + 1, 0);
      if (confirmations >= network.requiredConfirmations && !(await this.infoAgreed(network, tx.hash, info))) confirmations = network.requiredConfirmations - 1;
      return {
        state: "included",
        success,
        blockNumber: BigInt(info.blockNumber),
        confirmations,
        feeBase: BigInt(info.fee ?? 0),
        ...(success ? {} : { revertReason: info.receipt?.result ?? decodeMessage(info.resMessage) }),
      };
    }
    const expiration = Number(tx.prepared?.expiration ?? 0);
    // Past its own expiration (plus a minute for clock skew) a transaction can never be included.
    if (expiration && this.now() > expiration + 60_000) return { state: "dropped", reason: "Expired before the network included it" };
    if (!expiration && this.now() - tx.submittedAt.getTime() > DROP_AFTER_MS) return { state: "dropped", reason: "Not seen by the network for 30 minutes" };
    return { state: "pending" };
  }

  /** Same idea as EVM: before finality, every configured provider must report the same block and result. */
  private async infoAgreed(network: NetworkRef, hash: string, info: TronTxInfo) {
    const pool = this.pool(network);
    if (pool.size < 2) return true;
    const key = (r: TronTxInfo) => `${r.blockNumber ?? "none"}|${r.receipt?.result ?? r.result ?? "SUCCESS"}`;
    try {
      const r = await pool.quorum((req, signal) => req("/wallet/gettransactioninfobyid", { value: hash }, signal) as Promise<TronTxInfo>, key, 2);
      return key(r.value) === key(info);
    } catch (err) {
      if (err instanceof InconsistentRpcError || err instanceof RpcUnavailableError) return false;
      throw err;
    }
  }

  /** Wallet-broadcast mode: the on-chain transaction must carry the prepared bytes and the account's signature. */
  async matchesIntentOnChain(network: NetworkRef, hash: string, prepared: Record<string, unknown>, from: string): Promise<boolean | null> {
    const tx = await this.call<{ txID?: string; raw_data_hex?: string; signature?: string[] }>(network, "/wallet/gettransactionbyid", { value: hash });
    if (!tx.txID || !tx.raw_data_hex) return null;
    try {
      await this.verifySigned(network, JSON.stringify({ txID: tx.txID, raw_data_hex: tx.raw_data_hex, signature: tx.signature ?? [] }), prepared, from);
      return true;
    } catch {
      return false;
    }
  }

  async health(network: NetworkRef): Promise<NetworkHealth> {
    const t = Date.now();
    try {
      const head = await this.latestBlock(network);
      return { ok: true, latestBlock: BigInt(head.number), latencyMs: Date.now() - t, ...this.providerReport(network) };
    } catch (err) {
      return { ok: false, latestBlock: null, latencyMs: null, error: err instanceof RpcUnavailableError ? "RPC unavailable" : "RPC error", ...this.providerReport(network) };
    }
  }

  /** Passive per-network provider statistics of the pools created so far (no RPC calls). */
  poolStats(): PoolReport[] {
    return [...this.pools].map(([networkId, pool]) => ({ networkId, providers: pool.stats(), quorumCapable: pool.size >= 2, disagreements: pool.disagreements }));
  }

  private providerReport(network: NetworkRef) {
    if (!this.rpcUrls[network.id]?.length) return {};
    const pool = this.pool(network);
    return { providers: pool.stats(), quorumCapable: pool.size >= 2 };
  }
}

/** Node error messages arrive hex-encoded. */
function decodeMessage(m?: string) {
  if (!m) return "";
  if (!/^[0-9a-fA-F]+$/.test(m)) return m;
  try {
    return Buffer.from(m, "hex").toString("utf8");
  } catch {
    return m;
  }
}
