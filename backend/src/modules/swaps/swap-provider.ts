/**
 * Swap / bridge provider contract. One implementation today (LI.FI, which
 * aggregates DEXs and bridges); others can be added behind the same shape.
 * Every number here is the PROVIDER'S ESTIMATE, never a guarantee.
 */
export interface SwapQuoteRequest {
  fromChainId: number;
  toChainId: number;
  fromToken: string;
  toToken: string;
  fromAmountBase: bigint;
  fromAddress: string;
  toAddress: string;
  slippageBps: number;
}

export interface ProviderFee {
  name: string;
  amountBase: string;
  token: string;
  amountUsd: string | null;
  /** true = already deducted from the quoted output; false = paid on top */
  included: boolean;
}

export interface NormalisedQuote {
  provider: string;
  providerQuoteId: string | null;
  tool: string | null;
  toAmountBase: bigint;
  toAmountMinBase: bigint;
  approvalAddress: string | null;
  estimatedSeconds: number | null;
  fees: ProviderFee[];
  gasCosts: { amountBase: string; token: string; amountUsd: string | null }[];
  route: { type: string; tool: string; fromChainId: number; toChainId: number }[];
  transactionRequest: { to: string; data: string; value: string; chainId: number } | null;
}

export interface SwapStatus {
  status: "NOT_FOUND" | "INVALID" | "PENDING" | "DONE" | "FAILED";
  substatus: string | null;
  receivingTxHash: string | null;
  receivedAmountBase: string | null;
}

export interface SwapProvider {
  readonly name: string;
  quote(req: SwapQuoteRequest): Promise<NormalisedQuote>;
  status(q: { txHash: string; fromChainId: number; toChainId: number; tool: string | null }): Promise<SwapStatus>;
}

export class SwapProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "SwapProviderError";
  }
}

const str = (v: unknown) => (v === undefined || v === null ? null : String(v));

/** LI.FI REST API (https://li.quest). API key optional (higher rate limits). */
export class LifiProvider implements SwapProvider {
  readonly name = "lifi";
  constructor(
    private readonly apiKey: string | undefined,
    private readonly integrator: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly baseUrl = "https://li.quest/v1",
  ) {}

  private async get(path: string, params: Record<string, string>) {
    const url = `${this.baseUrl}${path}?${new URLSearchParams(params)}`;
    const res = await this.fetchImpl(url, {
      headers: { accept: "application/json", ...(this.apiKey ? { "x-lifi-api-key": this.apiKey } : {}) },
      signal: AbortSignal.timeout(15_000),
    }).catch((err: unknown) => {
      throw new SwapProviderError(`LI.FI unreachable: ${(err as Error).message}`, true);
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = typeof body.message === "string" ? body.message : `LI.FI responded ${res.status}`;
      throw new SwapProviderError(msg, res.status === 429 || res.status >= 500);
    }
    return body;
  }

  async quote(req: SwapQuoteRequest): Promise<NormalisedQuote> {
    const body = await this.get("/quote", {
      fromChain: String(req.fromChainId),
      toChain: String(req.toChainId),
      fromToken: req.fromToken,
      toToken: req.toToken,
      fromAmount: req.fromAmountBase.toString(),
      fromAddress: req.fromAddress,
      toAddress: req.toAddress,
      slippage: (req.slippageBps / 10_000).toString(),
      integrator: this.integrator,
    });
    const est = (body.estimate ?? {}) as Record<string, unknown>;
    const toAmount = str(est.toAmount);
    const toAmountMin = str(est.toAmountMin);
    if (!toAmount || !toAmountMin || !/^\d+$/.test(toAmount) || !/^\d+$/.test(toAmountMin)) throw new SwapProviderError("LI.FI returned no usable estimate", false);
    const fees = ((est.feeCosts as Record<string, unknown>[] | undefined) ?? []).map((f) => ({
      name: String(f.name ?? "fee"),
      amountBase: String(f.amount ?? "0"),
      token: String((f.token as { symbol?: string } | undefined)?.symbol ?? ""),
      amountUsd: str(f.amountUSD),
      included: f.included === true,
    }));
    const gasCosts = ((est.gasCosts as Record<string, unknown>[] | undefined) ?? []).map((g) => ({
      amountBase: String(g.amount ?? "0"),
      token: String((g.token as { symbol?: string } | undefined)?.symbol ?? ""),
      amountUsd: str(g.amountUSD),
    }));
    const steps = ((body.includedSteps as Record<string, unknown>[] | undefined) ?? []).map((s) => {
      const action = (s.action ?? {}) as { fromChainId?: number; toChainId?: number };
      return { type: String(s.type ?? "step"), tool: String(s.tool ?? ""), fromChainId: Number(action.fromChainId ?? req.fromChainId), toChainId: Number(action.toChainId ?? req.toChainId) };
    });
    const tr = body.transactionRequest as Record<string, unknown> | undefined;
    return {
      provider: this.name,
      providerQuoteId: str(body.id),
      tool: str(body.tool),
      toAmountBase: BigInt(toAmount),
      toAmountMinBase: BigInt(toAmountMin),
      approvalAddress: str(est.approvalAddress),
      estimatedSeconds: typeof est.executionDuration === "number" ? Math.round(est.executionDuration) : null,
      fees,
      gasCosts,
      route: steps,
      transactionRequest:
        tr && typeof tr.to === "string" && typeof tr.data === "string"
          ? { to: tr.to, data: tr.data, value: tr.value ? BigInt(String(tr.value)).toString() : "0", chainId: Number(tr.chainId ?? req.fromChainId) }
          : null,
    };
  }

  async status(q: { txHash: string; fromChainId: number; toChainId: number; tool: string | null }): Promise<SwapStatus> {
    try {
      const body = await this.get("/status", { txHash: q.txHash, fromChain: String(q.fromChainId), toChain: String(q.toChainId), ...(q.tool ? { bridge: q.tool } : {}) });
      const receiving = (body.receiving ?? {}) as { txHash?: string; amount?: string };
      const s = String(body.status ?? "NOT_FOUND");
      return {
        status: (["NOT_FOUND", "INVALID", "PENDING", "DONE", "FAILED"].includes(s) ? s : "PENDING") as SwapStatus["status"],
        substatus: str(body.substatus),
        receivingTxHash: receiving.txHash ?? null,
        receivedAmountBase: receiving.amount && /^\d+$/.test(receiving.amount) ? receiving.amount : null,
      };
    } catch (err) {
      // 404 means "not indexed yet", not failure (per LI.FI docs).
      if (err instanceof SwapProviderError && /not found|1003/i.test(err.message)) return { status: "NOT_FOUND", substatus: null, receivingTxHash: null, receivedAmountBase: null };
      throw err;
    }
  }
}
