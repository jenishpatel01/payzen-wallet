import { describe, expect, it } from "vitest";
import { RpcUnavailableError } from "../../src/modules/chains/chain.types.js";
import { endpointLabel, EndpointIdentityError, InconsistentRpcError, ProviderPool, type PoolOptions } from "../../src/modules/chains/rpc/provider-pool.js";

/** A scripted endpoint: each call takes the next behaviour, or repeats the last one. */
class FakeEndpoint {
  calls = 0;
  constructor(
    readonly name: string,
    private script: (() => Promise<string>)[],
  ) {}
  call() {
    const step = this.script[Math.min(this.calls, this.script.length - 1)]!;
    this.calls++;
    return step();
  }
}
const ok = (v: string) => () => Promise.resolve(v);
const down = () => () => Promise.reject(Object.assign(new Error("fetch failed"), { name: "HttpRequestError", status: 503 }));
const answerError = () => () => Promise.reject(Object.assign(new Error("execution reverted"), { name: "ContractFunctionRevertedError" }));
const hang = () => () => new Promise<string>(() => {});

function pool(endpoints: FakeEndpoint[], extra: Partial<PoolOptions<FakeEndpoint>> = {}) {
  const sleeps: number[] = [];
  let clock = 1_000_000;
  const p = new ProviderPool(
    "test-net",
    endpoints.map((e) => ({ label: e.name, client: e })),
    {
      timeoutMs: 50,
      isRetryable: (err) => (err as { name?: string }).name === "HttpRequestError",
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      now: () => clock,
      random: () => 0.5,
      ...extra,
    },
  );
  return { p, sleeps, advance: (ms: number) => (clock += ms) };
}

describe("RPC provider pool", () => {
  it("fails over to the next endpoint with exponential backoff", async () => {
    const a = new FakeEndpoint("a", [down()]);
    const b = new FakeEndpoint("b", [ok("from-b")]);
    const { p, sleeps } = pool([a, b]);
    expect(await p.run((c) => c.call())).toBe("from-b");
    expect(a.calls).toBe(1);
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThan(0);
  });

  it("returns provider answers (reverts) immediately, without retrying elsewhere", async () => {
    const a = new FakeEndpoint("a", [answerError()]);
    const b = new FakeEndpoint("b", [ok("never")]);
    const { p } = pool([a, b]);
    await expect(p.run((c) => c.call())).rejects.toThrow(/execution reverted/);
    expect(b.calls).toBe(0);
  });

  it("times out a hanging endpoint and uses another", async () => {
    const a = new FakeEndpoint("a", [hang()]);
    const b = new FakeEndpoint("b", [ok("b")]);
    const { p } = pool([a, b]);
    expect(await p.run((c) => c.call())).toBe("b");
    expect(p.stats()[0]!.lastError).toBe("TimeoutError");
  });

  it("reports RpcUnavailableError when every attempt fails", async () => {
    const { p } = pool([new FakeEndpoint("a", [down()]), new FakeEndpoint("b", [down()])]);
    await expect(p.run((c) => c.call())).rejects.toBeInstanceOf(RpcUnavailableError);
  });

  it("opens the circuit after repeated failures, then gives one trial after the cool-down", async () => {
    const a = new FakeEndpoint("a", [down(), down(), down(), ok("a-back")]);
    const { p, advance } = pool([a], { failureThreshold: 3, openMs: 10_000, maxAttempts: 1 });
    for (let i = 0; i < 3; i++) await expect(p.run((c) => c.call())).rejects.toBeInstanceOf(RpcUnavailableError);
    expect(p.stats()[0]!.state).toBe("open");
    // While open the endpoint is not called at all.
    const err = await p.run((c) => c.call()).catch((e: unknown) => e as RpcUnavailableError);
    expect(err).toBeInstanceOf(RpcUnavailableError);
    expect(String((err as Error).cause)).toMatch(/unhealthy/);
    expect(a.calls).toBe(3);
    advance(10_001);
    expect(await p.run((c) => c.call())).toBe("a-back");
    expect(p.stats()[0]!.state).toBe("healthy");
  });

  it("skips an open endpoint in favour of a healthy one", async () => {
    const a = new FakeEndpoint("a", [down()]);
    const b = new FakeEndpoint("b", [ok("b")]);
    const { p } = pool([a, b], { failureThreshold: 1, openMs: 10_000 });
    await p.run((c) => c.call());
    expect(a.calls).toBe(1);
    await p.run((c) => c.call());
    await p.run((c) => c.call());
    expect(a.calls).toBe(1);
    expect(b.calls).toBe(3);
  });

  it("prefers the faster endpoint once latencies are known", async () => {
    let clock = 0;
    const slow = new FakeEndpoint("slow", [async () => ((clock += 500), "slow")]);
    const fast = new FakeEndpoint("fast", [async () => ((clock += 5), "fast")]);
    const { p } = pool([slow, fast], { now: () => clock });
    await p.quorum((c) => c.call(), () => "same");
    expect(await p.run((c) => c.call())).toBe("fast");
  });

  it("disables an endpoint that serves another network and never uses it again", async () => {
    const wrong = new FakeEndpoint("wrong-chain", [ok("bad")]);
    const right = new FakeEndpoint("right-chain", [ok("good")]);
    const { p } = pool([wrong, right], {
      verifyIdentity: async (c) => {
        if (c.name === "wrong-chain") throw new EndpointIdentityError("chain id 1, expected 11155111");
      },
    });
    expect(await p.run((c) => c.call())).toBe("good");
    expect(await p.run((c) => c.call())).toBe("good");
    expect(wrong.calls).toBe(0);
    expect(p.stats()[0]).toMatchObject({ endpoint: "wrong-chain", state: "misconfigured" });
    expect(p.size).toBe(1);
  });

  it("failover-only mode (broadcasts) tries each endpoint at most once", async () => {
    const a = new FakeEndpoint("a", [down()]);
    const b = new FakeEndpoint("b", [down()]);
    const { p } = pool([a, b], { maxAttempts: 10 });
    await expect(p.run((c) => c.call(), { failoverOnly: true })).rejects.toBeInstanceOf(RpcUnavailableError);
    expect(a.calls + b.calls).toBe(2);
  });

  it("limits concurrent requests per network", async () => {
    let active = 0;
    let peak = 0;
    const e = new FakeEndpoint("a", [
      async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return "x";
      },
    ]);
    const { p } = pool([e], { maxConcurrent: 2 });
    await Promise.all(Array.from({ length: 6 }, () => p.run((c) => c.call())));
    expect(peak).toBe(2);
  });

  describe("quorum reads", () => {
    it("returns the answer enough providers agree on", async () => {
      const { p } = pool([new FakeEndpoint("a", [ok("block-0xaa")]), new FakeEndpoint("b", [ok("block-0xaa")]), new FakeEndpoint("c", [down()])]);
      const r = await p.quorum((c) => c.call(), (v) => v);
      expect(r).toMatchObject({ value: "block-0xaa", agreeing: 2, consulted: 2, quorum: true });
    });

    it("refuses to answer when providers disagree", async () => {
      const { p } = pool([new FakeEndpoint("a", [ok("block-0xaa")]), new FakeEndpoint("b", [ok("block-0xbb")])]);
      expect(p.disagreements).toBe(0);
      await expect(p.quorum((c) => c.call(), (v) => v)).rejects.toBeInstanceOf(InconsistentRpcError);
      expect(p.disagreements).toBe(1);
    });

    it("says so when a single provider means no quorum is possible", async () => {
      const { p } = pool([new FakeEndpoint("only", [ok("x")])]);
      expect(await p.quorum((c) => c.call(), (v) => v)).toMatchObject({ value: "x", quorum: false });
    });

    it("is unavailable, not wrong, when too few providers answer", async () => {
      const { p } = pool([new FakeEndpoint("a", [ok("x")]), new FakeEndpoint("b", [down()])]);
      await expect(p.quorum((c) => c.call(), (v) => v)).rejects.toBeInstanceOf(RpcUnavailableError);
    });
  });

  it("labels endpoints by host only, so API keys in URLs never leak", () => {
    expect(endpointLabel("https://eth-sepolia.g.alchemy.com/v2/SECRETKEY")).toBe("eth-sepolia.g.alchemy.com");
    expect(endpointLabel("https://user:pass@rpc.example.com/?apikey=x")).toBe("rpc.example.com");
    expect(endpointLabel("nonsense")).toBe("invalid-url");
  });
});
