import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  isAddress,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signature as toSignature,
  verifySignature,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
  type TransactionMessageBytesBase64,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import {
  BroadcastRejectedError,
  RpcUnavailableError,
  SignedTxError,
  type AssetRef,
  type Balance,
  type ChainAdapter,
  type ChainTxStatus,
  type NetworkHealth,
  type NetworkRef,
  type PreparedTx,
  type TransferRequest,
  type VerifiedSignedTx,
} from "./chain.types.js";

type Rpc = ReturnType<typeof createSolanaRpc>;

/** SPL token account size; rent for a new recipient account is a real, one-off cost. */
const TOKEN_ACCOUNT_SIZE = 165n;

const isTransportError = (err: unknown) => {
  const e = err as { name?: string; message?: string; context?: { __code?: number } };
  return (
    e?.name === "AbortError" ||
    e?.name === "TimeoutError" ||
    err instanceof TypeError ||
    /HTTP error|fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(e?.message ?? "")
  );
};

export class SolanaAdapter implements ChainAdapter {
  readonly family = "SOLANA" as const;
  private readonly rpcs = new Map<string, Rpc[]>();

  constructor(
    private readonly rpcUrls: Record<string, string[]>,
    private readonly timeoutMs: number,
    private readonly rpcFactory?: (network: NetworkRef) => Rpc,
  ) {}

  normaliseAddress(value: string): string | null {
    const a = value.trim();
    return isAddress(a) ? a : null;
  }

  private endpoints(network: NetworkRef): Rpc[] {
    const cached = this.rpcs.get(network.id);
    if (cached) return cached;
    const list = this.rpcFactory
      ? [this.rpcFactory(network)]
      : (this.rpcUrls[network.id] ?? []).map((u) => createSolanaRpc(u));
    if (!list.length) throw new RpcUnavailableError(network.id, new Error("No RPC URL configured"));
    this.rpcs.set(network.id, list);
    return list;
  }

  /** Runs against each configured endpoint in order until one answers (failover). */
  private async rpc<T>(network: NetworkRef, fn: (rpc: Rpc, signal: AbortSignal) => Promise<T>): Promise<T> {
    let last: unknown;
    for (const r of this.endpoints(network)) {
      try {
        return await fn(r, AbortSignal.timeout(this.timeoutMs));
      } catch (err) {
        if (!isTransportError(err)) throw err;
        last = err;
      }
    }
    throw new RpcUnavailableError(network.id, last);
  }

  async getBalance(network: NetworkRef, asset: AssetRef, owner: string): Promise<Balance> {
    return this.rpc(network, async (rpc, abortSignal) => {
      if (asset.kind === "NATIVE") {
        const res = await rpc.getBalance(address(owner), { commitment: "confirmed" }).send({ abortSignal });
        return { value: BigInt(res.value), atBlock: BigInt(res.context.slot) };
      }
      const res = await rpc
        .getTokenAccountsByOwner(address(owner), { mint: address(asset.contractAddress!) }, { encoding: "jsonParsed", commitment: "confirmed" })
        .send({ abortSignal });
      let total = 0n;
      for (const acc of res.value) {
        const info = (acc.account.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } }).parsed?.info;
        total += BigInt(info?.tokenAmount?.amount ?? "0");
      }
      return { value: total, atBlock: BigInt(res.context.slot) };
    });
  }

  async prepareTransfer(network: NetworkRef, req: TransferRequest): Promise<PreparedTx> {
    return this.rpc(network, async (rpc, abortSignal) => {
      const from = address(req.from);
      const to = address(req.to);
      const signer = createNoopSigner(from);
      const instructions: Instruction[] = [];
      const extras: { label: string; amountBase: bigint }[] = [];

      if (req.asset.kind === "NATIVE") {
        instructions.push(getTransferSolInstruction({ source: signer, destination: to, amount: req.amount }));
      } else {
        const mint = address(req.asset.contractAddress!);
        const [sourceAta] = await findAssociatedTokenPda({ owner: from, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
        const [destAta] = await findAssociatedTokenPda({ owner: to, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS });
        const destInfo = await rpc.getAccountInfo(destAta, { encoding: "base64", commitment: "confirmed" }).send({ abortSignal });
        if (!destInfo.value) {
          instructions.push(getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: destAta, owner: to, mint }));
          const rent = await rpc.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE).send({ abortSignal });
          extras.push({ label: "Recipient token account rent (one-off)", amountBase: BigInt(rent) });
        }
        instructions.push(
          getTransferCheckedInstruction({ source: sourceAta, mint, destination: destAta, authority: signer, amount: req.amount, decimals: req.asset.decimals }),
        );
      }

      const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send({ abortSignal });
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayer(from, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
        (m) => appendTransactionMessageInstructions(instructions, m),
      );
      const compiled = compileTransaction(message);
      const messageBase64 = getBase64Decoder().decode(compiled.messageBytes);
      const feeRes = await rpc.getFeeForMessage(messageBase64 as TransactionMessageBytesBase64, { commitment: "confirmed" }).send({ abortSignal });
      if (feeRes.value === null) throw new RpcUnavailableError(network.id, new Error("Fee unavailable for this blockhash"));
      const fee = BigInt(feeRes.value);
      const extra = extras.reduce((s, e) => s + e.amountBase, 0n);
      const chosen = { speed: "standard" as const, expectedFeeBase: fee, maxFeeBase: fee, params: { feeLamports: fee.toString() } };
      return {
        unsignedTx: {
          encoding: "base64",
          transaction: getBase64EncodedWireTransaction(compiled),
          messageBase64,
          feePayer: from,
          lastValidBlockHeight: blockhash.lastValidBlockHeight.toString(),
        },
        fee: {
          options: [chosen],
          method: "getFeeForMessage (base fee; no priority fee added)",
          estimatedAt: new Date().toISOString(),
          extras,
        },
        chosen: { ...chosen, maxFeeBase: fee + extra, expectedFeeBase: fee + extra },
      };
    });
  }

  private decodeWire(base64: string) {
    try {
      return getTransactionDecoder().decode(getBase64Encoder().encode(base64));
    } catch {
      throw new SignedTxError("invalid", "Could not decode the signed Solana transaction");
    }
  }

  async verifySigned(_network: NetworkRef, signed: string, prepared: Record<string, unknown>, expectedFrom: string): Promise<VerifiedSignedTx> {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signed) || signed.length > 4096) throw new SignedTxError("invalid", "Signed transaction must be base64");
    const tx = this.decodeWire(signed);
    // The wallet must sign exactly the message we prepared: same instructions, accounts and blockhash.
    if (getBase64Decoder().decode(tx.messageBytes) !== prepared.messageBase64)
      throw new SignedTxError("mismatch", "Signed transaction does not match the reviewed one");
    const sig = tx.signatures[expectedFrom as Address];
    if (!sig) throw new SignedTxError("invalid", "The fee payer has not signed this transaction");
    const key = await getPublicKeyFromAddress(address(expectedFrom));
    if (!(await verifySignature(key, sig, tx.messageBytes))) throw new SignedTxError("invalid", "Signature verification failed");
    return { hash: getBase58Decoder().decode(sig), from: expectedFrom, notes: [] };
  }

  /** For wallets that broadcast themselves (signAndSendTransaction). */
  async fetchTransaction(network: NetworkRef, hash: string) {
    return this.rpc(network, async (rpc, abortSignal) => {
      const res = await rpc
        .getTransaction(toSignature(hash), { encoding: "base64", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
        .send({ abortSignal });
      if (!res) return null;
      const wire = (res.transaction as unknown as [string, string])[0];
      const decoded = this.decodeWire(wire);
      return { messageBase64: getBase64Decoder().decode(decoded.messageBytes) };
    });
  }

  async broadcast(network: NetworkRef, signed: string): Promise<string> {
    return this.rpc(network, async (rpc, abortSignal) => {
      try {
        return await rpc
          .sendTransaction(signed as Base64EncodedWireTransaction, { encoding: "base64", preflightCommitment: "confirmed" })
          .send({ abortSignal });
      } catch (err) {
        if (isTransportError(err)) throw err;
        const msg = JSON.stringify((err as { context?: unknown }).context ?? {}) + String((err as Error).message ?? "");
        const code = /blockhash not found/i.test(msg) ? "BLOCKHASH_EXPIRED" : /insufficient/i.test(msg) ? "INSUFFICIENT_FUNDS" : "REJECTED";
        throw new BroadcastRejectedError(code, "The network rejected this transaction");
      }
    });
  }

  async getStatus(network: NetworkRef, tx: { hash: string; prepared?: Record<string, unknown> }): Promise<ChainTxStatus> {
    return this.rpc(network, async (rpc, abortSignal) => {
      const { value } = await rpc.getSignatureStatuses([toSignature(tx.hash)], { searchTransactionHistory: true }).send({ abortSignal });
      const status = value[0];
      if (!status) {
        const lastValid = tx.prepared?.lastValidBlockHeight;
        if (lastValid !== undefined) {
          const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send({ abortSignal });
          if (BigInt(height) > BigInt(String(lastValid))) return { state: "dropped", reason: "Blockhash expired before the transaction landed" };
        }
        return { state: "pending" };
      }
      const confirmations =
        status.confirmationStatus === "finalized" ? network.requiredConfirmations : status.confirmationStatus === "confirmed" ? 1 : 0;
      let feeBase: bigint | null = null;
      if (status.confirmationStatus !== "processed") {
        const detail = await rpc
          .getTransaction(toSignature(tx.hash), { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
          .send({ abortSignal });
        feeBase = detail?.meta ? BigInt(detail.meta.fee) : null;
      }
      return { state: "included", success: status.err === null, blockNumber: BigInt(status.slot), confirmations, feeBase };
    });
  }

  async health(network: NetworkRef): Promise<NetworkHealth> {
    const t = Date.now();
    try {
      const slot = await this.rpc(network, (rpc, abortSignal) => rpc.getSlot({ commitment: "confirmed" }).send({ abortSignal }));
      return { ok: true, latestBlock: BigInt(slot), latencyMs: Date.now() - t };
    } catch (err) {
      return { ok: false, latestBlock: null, latencyMs: null, error: err instanceof RpcUnavailableError ? "RPC unavailable" : "RPC error" };
    }
  }
}
