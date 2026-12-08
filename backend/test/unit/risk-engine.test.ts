import { describe, expect, it } from "vitest";
import { evaluateRules, levelOf, RULES } from "../../src/modules/copilot/risk/rules.js";
import { lookupThreats, NoThreatIntelProvider, type ThreatIntelProvider } from "../../src/modules/copilot/risk/threat-intel.js";
import type { RiskFacts, RiskRule } from "../../src/modules/copilot/risk/types.js";

/** Pure rules: facts in, explained indicators out. No database, no RPC. */
const SPENDER = "0x00000000000000000000000000000000000000ab";
const TOKEN = "0x94a9d9ac8a22534e3faca9f4e7f2e2cf85d5e4c8";

const facts = (over: Partial<RiskFacts> = {}): RiskFacts => ({
  family: "EVM",
  network: { id: "ethereum-sepolia", name: "Sepolia", isTestnet: true },
  action: "native_transfer",
  to: SPENDER,
  recipient: SPENDER,
  decodedFunction: null,
  undecodedCall: false,
  permissions: [],
  recipientIsContract: null,
  contactName: null,
  ownAccount: false,
  previouslyPaid: true,
  lookalikeOf: null,
  asset: null,
  amountBase: null,
  balanceBase: null,
  threats: [],
  threatProvider: null,
  ...over,
});
const approval = (over: Partial<RiskFacts["permissions"][number]> = {}) => ({ kind: "erc20_allowance" as const, token: TOKEN, spender: SPENDER, amount: "1", unlimited: false, revokes: false, ...over });
const codes = (f: RiskFacts) => evaluateRules(f).indicators.map((i) => i.code);
const run = (f: RiskFacts) => evaluateRules(f).indicators;

describe("risk rules", () => {
  it("every rule has a unique id and every indicator carries its rule and an explanation", () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    const all = run(facts({ action: "token_approval", permissions: [approval({ unlimited: true })], recipientIsContract: false, lookalikeOf: "Bob", undecodedCall: true }));
    expect(all.length).toBeGreaterThan(2);
    for (const i of all) {
      expect(RULES.map((r) => r.id)).toContain(i.rule);
      expect(i.message.length).toBeGreaterThan(20);
      expect(["verified", "heuristic"]).toContain(i.basis);
    }
  });

  it("grades token approvals: limited medium, unlimited high, to a plain wallet critical", () => {
    expect(levelOf(run(facts({ action: "token_approval", permissions: [approval()], recipientIsContract: true })))).toBe("medium");
    expect(levelOf(run(facts({ action: "token_approval", permissions: [approval({ unlimited: true })], recipientIsContract: true })))).toBe("high");
    const drain = run(facts({ action: "token_approval", permissions: [approval({ unlimited: true })], recipientIsContract: false }));
    expect(levelOf(drain)).toBe("critical");
    expect(drain.find((i) => i.severity === "critical")).toMatchObject({ code: "UNLIMITED_PERMISSION_TO_WALLET", basis: "verified", rule: "permission.to_non_contract" });
    expect(drain.find((i) => i.severity === "critical")!.recommendation).toBeTruthy();
    // A limited approval to a plain wallet is a heuristic warning, not critical.
    expect(run(facts({ action: "token_approval", permissions: [approval()], recipientIsContract: false })).map((i) => [i.code, i.severity])).toContainEqual(["APPROVAL_TO_EOA", "high"]);
  });

  it("treats a collection-wide NFT operator approval to a plain wallet as critical", () => {
    const f = facts({ action: "nft_operator_approval", permissions: [approval({ kind: "operator_all", amount: null, unlimited: true })], recipientIsContract: false });
    expect(codes(f)).toEqual(["OPERATOR_APPROVAL_ALL", "UNLIMITED_PERMISSION_TO_WALLET"]);
  });

  it("doesn't call a permission to the user's own wallet critical, or one it couldn't check", () => {
    expect(levelOf(run(facts({ action: "token_approval", permissions: [approval({ unlimited: true })], recipientIsContract: false, ownAccount: true })))).toBe("high");
    expect(codes(facts({ action: "token_approval", permissions: [approval({ unlimited: true })], recipientIsContract: null }))).not.toContain("UNLIMITED_PERMISSION_TO_WALLET");
  });

  it("reports revocations as information, without permission warnings", () => {
    const f = facts({ action: "token_approval", permissions: [approval({ amount: "0", revokes: true })], recipientIsContract: false });
    expect(codes(f)).toEqual(["APPROVAL_REVOCATION"]);
    expect(levelOf(run(f))).toBe("low");
  });

  it("explains Permit2 allowances with their expiry", () => {
    const [i] = run(facts({ action: "token_approval", permissions: [approval({ kind: "permit2_allowance", unlimited: true, expiration: 1_900_000_000 })], recipientIsContract: true }));
    expect(i).toMatchObject({ code: "PERMIT2_APPROVAL", severity: "high" });
    expect(i!.message).toContain("2030-03-17");
  });

  it("flags transfer patterns", () => {
    expect(codes(facts({ previouslyPaid: false }))).toEqual(["NEW_RECIPIENT"]);
    expect(codes(facts({ previouslyPaid: false, contactName: "Bob" }))).toEqual([]);
    expect(codes(facts({ lookalikeOf: "Bob" }))).toEqual(["ADDRESS_LOOKALIKE"]);
    expect(codes(facts({ action: "token_transfer", to: TOKEN, recipient: TOKEN, asset: { symbol: "USDC", contractAddress: TOKEN } }))).toEqual(["SEND_TO_TOKEN_CONTRACT"]);
    expect(codes(facts({ asset: { symbol: "ETH", contractAddress: null }, amountBase: 81n, balanceBase: 100n }))).toEqual(["LARGE_SHARE_OF_BALANCE"]);
    expect(codes(facts({ asset: { symbol: "ETH", contractAddress: null }, amountBase: 80n, balanceBase: 100n }))).toEqual([]);
    expect(codes(facts({ recipientIsContract: true }))).toEqual(["NATIVE_TO_CONTRACT"]);
    expect(codes(facts({ action: "contract_call", undecodedCall: true }))).toEqual(["UNDECODED_CALL"]);
    expect(codes(facts({ action: "contract_call", decodedFunction: "transferFrom" }))).toEqual(["TRANSFER_FROM"]);
  });

  it("passes provider statements through with the provider's name; only confirmed listings are critical", () => {
    const threat = { address: SPENDER, category: "drainer", description: "Reported drainer contract.", reference: "https://intel.example/x" };
    const confirmed = run(facts({ threats: [{ ...threat, confidence: "confirmed" }], threatProvider: "ExampleIntel" }));
    expect(confirmed).toEqual([expect.objectContaining({ code: "THREAT_LISTED", severity: "critical", rule: "threat_intel" })]);
    expect(confirmed[0]!.message).toContain("ExampleIntel lists");
    const suspected = run(facts({ threats: [{ ...threat, confidence: "suspected" }], threatProvider: "ExampleIntel" }));
    expect(suspected).toEqual([expect.objectContaining({ code: "THREAT_SUSPECTED", severity: "medium", basis: "heuristic" })]);
    expect(suspected[0]!.message).toContain("not a confirmed listing");
  });

  it("reports a failing rule instead of dropping it silently", () => {
    const broken: RiskRule = { id: "broken", description: "throws", evaluate: () => { throw new Error("bug"); } };
    const r = evaluateRules(facts({ lookalikeOf: "Bob" }), [...RULES, broken]);
    expect(r.failedRules).toEqual(["broken"]);
    expect(r.indicators.map((i) => i.code)).toEqual(["ADDRESS_LOOKALIKE"]);
  });

  it("maps severities to a level", () => {
    expect(levelOf([])).toBe("low");
    expect(levelOf([{ severity: "info" }])).toBe("low");
    expect(levelOf([{ severity: "low" }, { severity: "medium" }])).toBe("medium");
    expect(levelOf([{ severity: "critical" }, { severity: "low" }])).toBe("critical");
  });
});

describe("threat-intelligence lookups", () => {
  const input = { networkId: "ethereum-sepolia", family: "EVM", addresses: [SPENDER] };
  const provider = (lookup: ThreatIntelProvider["lookup"]): ThreatIntelProvider => ({ name: "ExampleIntel", configured: true, lookup });

  it("says when no provider is configured, and checks nothing", async () => {
    const r = await lookupThreats(new NoThreatIntelProvider(), input);
    expect(r).toEqual({ signals: [], status: { provider: null, status: "not_configured", matches: 0 } });
  });

  it("keeps only statements about the addresses asked about", async () => {
    const r = await lookupThreats(
      provider(async () => [
        { address: SPENDER.toUpperCase().replace("0X", "0x"), category: "phishing", confidence: "confirmed", description: "x", reference: null },
        { address: TOKEN, category: "phishing", confidence: "confirmed", description: "unrelated", reference: null },
        { address: SPENDER, category: "odd", confidence: "certain" as never, description: "bad confidence value", reference: null },
      ]),
      input,
    );
    expect(r.signals).toHaveLength(1);
    expect(r.status).toEqual({ provider: "ExampleIntel", status: "checked", matches: 1 });
  });

  it("reports a failing or slow provider as unavailable, never as clean", async () => {
    expect((await lookupThreats(provider(async () => { throw new Error("down"); }), input)).status.status).toBe("unavailable");
    const slow = await lookupThreats(provider(() => new Promise(() => {})), input);
    expect(slow).toEqual({ signals: [], status: { provider: "ExampleIntel", status: "unavailable", matches: 0 } });
  }, 5_000);
});
