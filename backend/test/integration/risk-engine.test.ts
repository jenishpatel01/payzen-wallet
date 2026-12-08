import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { THREAT_INTEL_PROVIDER, type ThreatIntelProvider } from "../../src/modules/copilot/risk/threat-intel.js";
import type { ThreatSignal } from "../../src/modules/copilot/risk/types.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner } from "../helpers/wallet.js";

/**
 * The risk engine end to end, with a stand-in threat-intelligence provider (PAYZEN ships none).
 * A confirmed listing is reported as critical and attributed to the provider; nothing is blocked.
 */
const NET = "ethereum-sepolia";
const LISTED = "0x00000000000000000000000000000000000bad01";
const SUSPECT = "0x00000000000000000000000000000000000bad02";
const CLEAN = "0x00000000000000000000000000000000000c1ea0";

const provider: ThreatIntelProvider & { listings: ThreatSignal[]; down: boolean } = {
  name: "ExampleIntel",
  configured: true,
  listings: [],
  down: false,
  async lookup({ addresses }) {
    if (this.down) throw new Error("provider down");
    return this.listings.filter((l) => addresses.includes(l.address));
  },
};

let ctx: TestContext;
let alice: Session;
let accountId: string;
beforeAll(async () => {
  ctx = await createTestApp({ overrides: [[THREAT_INTEL_PROVIDER, provider]] });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  provider.down = false;
  provider.listings = [
    { address: LISTED, category: "drainer", confidence: "confirmed", description: "Reported drainer wallet.", reference: "https://intel.example/listing/1" },
    { address: SUSPECT, category: "phishing", confidence: "suspected", description: "Seen in phishing reports.", reference: null },
  ];
  alice = await signUp(ctx, "alice@example.com", "Alice");
  const signer = newSigner();
  accountId = (await addEvmWallet(alice, signer.address)).accountId;
  ctx.evm[NET]!.setNative(signer.address, ETH);
});

const analyze = (to: string) => api(alice).post("/copilot/analyze", { networkId: NET, accountId, to, valueBase: "1000" });

describe("transaction risk engine", () => {
  it("reports a confirmed provider listing as critical, attributed, explained and not blocking", async () => {
    const a = (await analyze(LISTED)).body.data;
    expect(a).toMatchObject({ riskSeverity: "critical", riskLevel: "high", blocking: false, threatIntel: { provider: "ExampleIntel", status: "checked", matches: 1 } });
    const listed = a.riskIndicators.find((i: { code: string }) => i.code === "THREAT_LISTED");
    expect(listed).toMatchObject({ severity: "critical", basis: "verified", rule: "threat_intel" });
    expect(listed.message).toContain("ExampleIntel lists");
    expect(listed.recommendation).toBeTruthy();
    expect(a.limitations[0]).toMatch(/Checked against ExampleIntel. Not being listed doesn't mean/);
  });

  it("keeps a suspected listing at medium and says it isn't confirmed", async () => {
    const a = (await analyze(SUSPECT)).body.data;
    expect(a.riskSeverity).toBe("medium");
    expect(a.riskIndicators.find((i: { code: string }) => i.code === "THREAT_SUSPECTED").message).toContain("not a confirmed listing");
  });

  it("doesn't block preparing a transfer to a listed address: the user decides", async () => {
    const eth = await assetId(ctx, NET, "ETH");
    const prep = await api(alice).post("/transactions/prepare", { accountId, networkId: NET, assetId: eth, to: LISTED, amount: "0.01" });
    expect(prep.status).toBe(200);
    expect(prep.body.data.unsignedTransaction.to.toLowerCase()).toBe(LISTED);
    expect(prep.body.data.analysis).toMatchObject({ riskSeverity: "critical", blocking: false });
  });

  it("says when the provider is down instead of reporting the address as clean", async () => {
    provider.down = true;
    const a = (await analyze(LISTED)).body.data;
    expect(a.threatIntel).toEqual({ provider: "ExampleIntel", status: "unavailable", matches: 0 });
    expect(a.limitations[0]).toMatch(/didn't answer/);
    expect(a.riskIndicators.map((i: { code: string }) => i.code)).not.toContain("THREAT_LISTED");
  });

  it("adds nothing for an address the provider doesn't list", async () => {
    const a = (await analyze(CLEAN)).body.data;
    expect(a.threatIntel.matches).toBe(0);
    expect(a.riskIndicators.map((i: { code: string }) => i.code)).toEqual(["NEW_RECIPIENT"]);
  });
});

describe("without a provider (the shipped default)", () => {
  let plain: TestContext;
  beforeAll(async () => {
    plain = await createTestApp();
  });
  afterAll(async () => {
    await plain.app.close();
  });

  it("states that no threat lists were checked", async () => {
    await resetDb(plain.prisma, plain.app);
    const s = await signUp(plain, "bob@example.com", "Bob");
    const acc = (await addEvmWallet(s, newSigner().address)).accountId;
    const a = (await api(s).post("/copilot/analyze", { networkId: NET, accountId: acc, to: LISTED, valueBase: "1" })).body.data;
    expect(a.threatIntel).toEqual({ provider: null, status: "not_configured", matches: 0 });
    expect(a.limitations[0]).toMatch(/No threat-intelligence provider is configured/);
    expect(a.riskSeverity).toBe("low");
  });
});
