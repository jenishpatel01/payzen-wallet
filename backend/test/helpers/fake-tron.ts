import { TronWeb, utils as tw } from "tronweb";
import { decodeAbiParameters, encodeAbiParameters, keccak256, toBytes, type Hex } from "viem";
import type { TronRequest } from "../../src/modules/chains/tron/tron-http.js";

/** Nile's real genesis id, so the adapter's identity pin passes. */
export const NILE_GENESIS = "0000000000000000d698d4192c56cb6be724a558448e2684802de4d6cd8690dc";
const TRANSFER_TOPIC = keccak256(toBytes("Transfer(address,address,uint256)")).slice(2);

interface StoredTx {
  id: string;
  rawHex: string;
  signatures: string[];
  owner: string; // base58
  kind: "trx" | "trc20";
  to: string; // base58 recipient
  amount: bigint;
  contract: string | null; // base58
  blockNumber?: number;
  ok?: boolean;
}

const hex41 = (base58: string) => TronWeb.address.toHex(base58).toLowerCase();
const b58 = (hex: string) => TronWeb.address.fromHex(hex.toLowerCase());
const idOf = (rawHex: string) => {
  const h = tw.crypto.SHA256(tw.code.hexStr2byteArray(rawHex.toUpperCase()));
  return (typeof h === "string" ? h : tw.bytes.byteArray2hexStr(h)).replace(/^0x/, "").toLowerCase();
};

/**
 * In-memory TRON full node (HTTP `/wallet/*` subset) for tests. It decodes and
 * signature-checks broadcasts with TronWeb, so the production TronAdapter runs
 * unchanged against it. It is a test double: no consensus, no resource model
 * beyond what the adapter reads.
 */
export class FakeTron {
  block = 73_000_000;
  timestamp = 1_800_000_000_000;
  genesis = NILE_GENESIS;
  trx = new Map<string, bigint>();
  activated = new Set<string>();
  tokens = new Map<string, { symbol: string; name: string; decimals: number; balances: Map<string, bigint> }>();
  txs = new Map<string, StoredTx>();
  freeNetUsed = 0;
  down = false;
  rejectNext: { code: string; message?: string } | null = null;
  /** Override what gettransactioninfobyid reports (quorum tests). */
  infoOverride: ((info: Record<string, unknown>) => Record<string, unknown>) | null = null;
  calls: string[] = [];

  setTrx(addr: string, sun: bigint) {
    this.trx.set(addr, sun);
    this.activated.add(addr);
  }
  addToken(contract: string, meta: { symbol: string; name: string; decimals: number }) {
    this.tokens.set(contract, { ...meta, balances: new Map() });
  }
  setToken(contract: string, addr: string, amount: bigint) {
    this.tokens.get(contract)!.balances.set(addr, amount);
  }
  /** Replace a height's id to simulate a reorganisation. */
  blockIdOverride = new Map<number, string>();
  blockId(n: number) {
    return this.blockIdOverride.get(n) ?? n.toString(16).padStart(16, "0") + "ab".repeat(24);
  }
  mine(n = 1) {
    this.block += n;
    this.timestamp += n * 3000;
  }
  /** Includes a broadcast transaction in the next block and applies it. */
  include(id: string, ok = true) {
    const t = this.txs.get(id);
    if (!t) throw new Error(`unknown tx ${id}`);
    this.mine();
    t.blockNumber = this.block;
    t.ok = ok;
    if (!ok) return;
    if (t.kind === "trx") {
      this.trx.set(t.owner, (this.trx.get(t.owner) ?? 0n) - t.amount);
      this.trx.set(t.to, (this.trx.get(t.to) ?? 0n) + t.amount);
      this.activated.add(t.to);
    } else {
      const tok = this.tokens.get(t.contract!)!;
      tok.balances.set(t.owner, (tok.balances.get(t.owner) ?? 0n) - t.amount);
      tok.balances.set(t.to, (tok.balances.get(t.to) ?? 0n) + t.amount);
    }
  }

  /** Records an incoming transfer from someone outside PAYZEN (indexer tests). */
  external(kind: "trx" | "trc20", from: string, to: string, amount: bigint, contract: string | null = null, ok = true) {
    const id = `${this.txs.size.toString(16).padStart(8, "0")}${"cd".repeat(28)}`;
    this.txs.set(id, { id, rawHex: "", signatures: [], owner: from, kind, to, amount, contract });
    this.include(id, ok);
    return id;
  }

  request: TronRequest = async (path, body) => this.handle(path, body);

  private info(t: StoredTx) {
    const base: Record<string, unknown> = {
      id: t.id,
      blockNumber: t.blockNumber,
      fee: t.kind === "trc20" ? 6_000_000 : 0,
      receipt: { result: t.ok ? "SUCCESS" : "REVERT" },
      ...(t.ok ? {} : { result: "FAILED" }),
      log:
        t.kind === "trc20" && t.ok
          ? [{ address: hex41(t.contract!).slice(2), topics: [TRANSFER_TOPIC, `000000000000000000000000${hex41(t.owner).slice(2)}`, `000000000000000000000000${hex41(t.to).slice(2)}`], data: t.amount.toString(16).padStart(64, "0") }]
          : [],
    };
    return this.infoOverride ? this.infoOverride(base) : base;
  }

  private txJson(t: StoredTx) {
    const contract =
      t.kind === "trx"
        ? { type: "TransferContract", parameter: { value: { owner_address: hex41(t.owner), to_address: hex41(t.to), amount: Number(t.amount) } } }
        : { type: "TriggerSmartContract", parameter: { value: { owner_address: hex41(t.owner), contract_address: hex41(t.contract!), data: `a9059cbb${encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [`0x${hex41(t.to).slice(2)}` as Hex, t.amount]).slice(2)}` } } };
    return { txID: t.id, raw_data_hex: t.rawHex, signature: t.signatures, raw_data: { contract: [contract] }, ret: [{ contractRet: t.ok === false ? "REVERT" : "SUCCESS" }] };
  }

  private async handle(path: string, body: Record<string, unknown>): Promise<unknown> {
    this.calls.push(path);
    if (this.down) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    switch (path) {
      case "/wallet/getblockbynum": {
        const num = Number(body.num);
        if (num === 0) return { blockID: this.genesis };
        if (num > this.block) return {};
        const txs = [...this.txs.values()].filter((t) => t.blockNumber === num).map((t) => this.txJson(t));
        return { blockID: this.blockId(num), block_header: { raw_data: { number: num, timestamp: this.timestamp - (this.block - num) * 3000, parentHash: this.blockId(num - 1) } }, ...(txs.length ? { transactions: txs } : {}) };
      }
      case "/wallet/getblock":
        return { blockID: this.blockId(this.block), block_header: { raw_data: { number: this.block, timestamp: this.timestamp } } };
      case "/wallet/gettransactioninfobyblocknum": {
        const num = Number(body.num);
        return [...this.txs.values()].filter((t) => t.blockNumber === num).map((t) => this.info(t));
      }
      case "/wallet/getchainparameters":
        return {
          chainParameter: [
            { key: "getTransactionFee", value: 1000 },
            { key: "getEnergyFee", value: 100 },
            { key: "getCreateAccountFee", value: 100_000 },
            { key: "getCreateNewAccountFeeInSystemContract", value: 1_000_000 },
            { key: "getMaxFeeLimit", value: 15_000_000_000 },
          ],
        };
      case "/wallet/getaccountresource":
        return { freeNetLimit: 600, freeNetUsed: this.freeNetUsed };
      case "/wallet/getaccount": {
        const a = String(body.address);
        return this.activated.has(a) ? { address: hex41(a), balance: Number(this.trx.get(a) ?? 0n) } : {};
      }
      case "/wallet/getcontract": {
        const c = String(body.value);
        return this.tokens.has(c) ? { bytecode: "6080604052", contract_address: hex41(c) } : {};
      }
      case "/wallet/triggerconstantcontract":
        return this.constant(String(body.contract_address), String(body.owner_address), String(body.function_selector), String(body.parameter ?? ""));
      case "/wallet/broadcasthex":
        return this.broadcast(String(body.transaction));
      case "/wallet/gettransactioninfobyid": {
        const t = this.txs.get(String(body.value));
        return t?.blockNumber !== undefined ? this.info(t) : {};
      }
      case "/wallet/gettransactionbyid": {
        const t = this.txs.get(String(body.value));
        return t ? this.txJson(t) : {};
      }
      default:
        throw new Error(`FakeTron: ${path} not implemented`);
    }
  }

  private constant(contract: string, owner: string, selector: string, parameter: string) {
    const tok = this.tokens.get(contract);
    if (!tok) return { result: { result: false, message: "contract not found" } };
    const ok = (hex: string, energy = 0) => ({ result: { result: true }, constant_result: [hex.replace(/^0x/, "")], energy_used: energy });
    switch (selector) {
      case "balanceOf(address)": {
        const [who] = decodeAbiParameters([{ type: "address" }], `0x${parameter}`);
        return ok(encodeAbiParameters([{ type: "uint256" }], [tok.balances.get(b58(`41${who.slice(2)}`)) ?? 0n]));
      }
      case "symbol()":
        return ok(encodeAbiParameters([{ type: "string" }], [tok.symbol]));
      case "name()":
        return ok(encodeAbiParameters([{ type: "string" }], [tok.name]));
      case "decimals()":
        return ok(encodeAbiParameters([{ type: "uint256" }], [BigInt(tok.decimals)]));
      case "transfer(address,uint256)": {
        const [to, amount] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], `0x${parameter}`);
        if ((tok.balances.get(owner) ?? 0n) < amount) return ok(`08c379a0${"00".repeat(64)}`, 1_000);
        // First-time holders cost more energy (new storage slot), as on the real network.
        const recipientHolds = (tok.balances.get(b58(`41${to.slice(2)}`)) ?? 0n) > 0n;
        return ok(encodeAbiParameters([{ type: "bool" }], [true]), recipientHolds ? 14_650 : 29_650);
      }
      default:
        return { result: { result: false } };
    }
  }

  private broadcast(hex: string) {
    if (this.rejectNext) {
      const r = this.rejectNext;
      this.rejectNext = null;
      return { result: false, code: r.code, message: Buffer.from(r.message ?? r.code).toString("hex") };
    }
    // Transaction { raw_data = 1 (bytes); signature = 2 (repeated bytes) }
    const bytes = Buffer.from(hex, "hex");
    let i = 0;
    let rawHex = "";
    const sigs: string[] = [];
    const varint = () => {
      let shift = 0;
      let out = 0;
      for (;;) {
        const b = bytes[i++]!;
        out |= (b & 0x7f) << shift;
        if (!(b & 0x80)) return out;
        shift += 7;
      }
    };
    while (i < bytes.length) {
      const tag = bytes[i++];
      const len = varint();
      const chunk = bytes.subarray(i, i + len).toString("hex");
      i += len;
      if (tag === 0x0a) rawHex = chunk;
      else if (tag === 0x12) sigs.push(chunk);
    }
    const id = idOf(rawHex);
    if (this.txs.has(id)) return { result: false, code: "DUP_TRANSACTION_ERROR", message: Buffer.from("dup").toString("hex") };
    if (sigs.length !== 1) return { result: false, code: "SIGERROR", message: "" };
    const signer = b58(tw.crypto.ecRecover(id, sigs[0]!));
    type Decoded = { contract: { parameter: { value: Record<string, string | number> }; type: string }[]; expiration: number };
    // The contract type sits inside the bytes; TriggerSmartContract payloads carry a contract_address.
    let kind: "trx" | "trc20" = "trc20";
    let decoded: Decoded;
    try {
      decoded = tw.deserializeTx.deserializeTransaction("TriggerSmartContract", rawHex) as Decoded;
      if (!decoded.contract[0]?.parameter.value.contract_address) throw new Error("not a contract call");
    } catch {
      decoded = tw.deserializeTx.deserializeTransaction("TransferContract", rawHex) as Decoded;
      kind = "trx";
    }
    if (decoded.expiration <= this.timestamp) return { result: false, code: "TRANSACTION_EXPIRATION_ERROR", message: "" };
    const v = decoded.contract[0]!.parameter.value;
    const owner = b58(String(v.owner_address));
    if (owner !== signer) return { result: false, code: "SIGERROR", message: "" };
    let to: string;
    let amount: bigint;
    let contract: string | null = null;
    if (kind === "trx") {
      to = b58(String(v.to_address));
      amount = BigInt(v.amount!);
      if ((this.trx.get(owner) ?? 0n) < amount) return { result: false, code: "CONTRACT_VALIDATE_ERROR", message: Buffer.from("balance is not sufficient").toString("hex") };
    } else {
      contract = b58(String(v.contract_address));
      const [rcpt, amt] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], `0x${String(v.data).toLowerCase().slice(8)}`);
      to = b58(`41${rcpt.slice(2)}`);
      amount = amt;
    }
    this.txs.set(id, { id, rawHex, signatures: sigs, owner, kind, to, amount, contract });
    return { result: true, txid: id };
  }
}
