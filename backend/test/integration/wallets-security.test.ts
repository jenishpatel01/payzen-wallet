import { randomBytes } from "node:crypto";
import request from "supertest";
import { decodeFunctionData, erc20Abi, RpcRequestError } from "viem";
import { nftOperatorAbi, permit2Abi, PERMIT2_ADDRESS } from "../../src/modules/chains/approvals-abi.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { enableMfa } from "../helpers/mfa.js";
import { addEvmWallet, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64url") } }); // admin routes need MFA
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "ethereum-sepolia";
let alice: Session;
let signer: ReturnType<typeof newSigner>;

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  const fake = ctx.evm[NET]!;
  Object.assign(fake, { down: false, rejectNext: null, logsError: null, block: 50_000n });
  fake.txs.clear();
  fake.nonces.clear();
  fake.approvalLogs = [];
  fake.allowances.clear();
  fake.nftTokenApprovalLogs = [];
  fake.operatorLogs = [];
  fake.operatorApprovals.clear();
  fake.permit2Logs = [];
  fake.permit2Allowances.clear();
  alice = await signUp(ctx, "alice@example.com", "Alice");
  signer = newSigner();
});

describe("wallets", () => {
  it("stores public addresses only and refuses any extra field (no keys, no phrases)", async () => {
    const res = await api(alice).post("/wallets", { name: "W", kind: "SELF_CUSTODY_IMPORTED", accounts: [{ family: "EVM", address: signer.address }], mnemonic: "abandon abandon" });
    expect(res.status).toBe(422);
    const acc = await api(alice).post("/wallets", { name: "W", kind: "SELF_CUSTODY_IMPORTED", accounts: [{ family: "EVM", address: signer.address, privateKey: "0x01" }] });
    expect(acc.status).toBe(422);
    expect(await ctx.prisma.wallet.count()).toBe(0);
  });

  it("validates, canonicalises and de-duplicates addresses", async () => {
    expect((await api(alice).post("/wallets", { name: "W", kind: "EXTERNAL", accounts: [{ family: "EVM", address: "0x123" }] })).status).toBe(422);
    expect((await api(alice).post("/wallets", { name: "W", kind: "EXTERNAL", accounts: [{ family: "SOLANA", address: signer.address }] })).body.error.code).toBe("INVALID_ADDRESS");
    const { walletId } = await addEvmWallet(alice, signer.address.toLowerCase());
    const w = (await api(alice).get(`/wallets/${walletId}`)).body.data;
    expect(w.accounts[0].address).toBe(signer.address); // EIP-55 checksum for display
    expect(w.custody).toBe("non-custodial");
    expect(w.accounts[0].ownershipVerified).toBe(false);
    const dup = await api(alice).post("/wallets", { name: "Again", kind: "EXTERNAL", accounts: [{ family: "EVM", address: signer.address }] });
    expect(dup.status).toBe(409);
  });

  it("marks ownership verified only after a valid signature on the server challenge", async () => {
    const { walletId, accountId } = await addEvmWallet(alice, signer.address);
    const ch = (await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-challenge`)).body.data;
    expect(ch.message).toContain("does not authorise any transaction");
    const wrong = await newSigner().signMessage({ message: ch.message });
    expect((await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, { challengeId: ch.challengeId, signature: wrong })).status).toBe(422);

    const ch2 = (await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-challenge`)).body.data;
    const sig = await signer.signMessage({ message: ch2.message });
    const ok = await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, { challengeId: ch2.challengeId, signature: sig });
    expect(ok.status).toBe(201);
    // Challenges are single-use.
    expect((await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, { challengeId: ch2.challengeId, signature: sig })).status).toBe(422);
    expect((await api(alice).get(`/wallets/${walletId}`)).body.data.accounts[0].ownershipVerified).toBe(true);
  });

  it("reads balances from the chain and reports per-network failures", async () => {
    const { walletId } = await addEvmWallet(alice, signer.address);
    ctx.evm[NET]!.setNative(signer.address, 3n * ETH + 1n);
    ctx.evm["base-sepolia"]!.down = true;
    const res = await api(alice).post(`/wallets/${walletId}/balances/refresh`);
    expect(res.status).toBe(201);
    const sepolia = res.body.data.results.find((r: { networkId: string }) => r.networkId === NET);
    const base = res.body.data.results.find((r: { networkId: string }) => r.networkId === "base-sepolia");
    expect(sepolia).toMatchObject({ ok: true, symbol: "ETH" });
    expect(base).toMatchObject({ ok: false, error: "RPC_UNAVAILABLE" });
    const eth = res.body.data.wallet.accounts[0].assets.find((a: { networkId: string }) => a.networkId === NET);
    expect(eth.balance).toMatchObject({ base: (3n * ETH + 1n).toString(), formatted: "3.000000000000000001", atBlock: "50000" });
    ctx.evm["base-sepolia"]!.down = false;
  });

  it("never replaces a balance read at a later block with an older reading", async () => {
    const { walletId } = await addEvmWallet(alice, signer.address);
    ctx.evm[NET]!.setNative(signer.address, 2n * ETH);
    await api(alice).post(`/wallets/${walletId}/balances/refresh`);
    // An overlapping refresh that reached a newer block first already stored its reading.
    const row = await ctx.prisma.walletAsset.findFirstOrThrow({ where: { account: { walletId }, asset: { networkId: NET, kind: "NATIVE" } } });
    await ctx.prisma.walletAsset.update({ where: { id: row.id }, data: { balanceBase: (5n * ETH).toString(), balanceBlock: 60_000n } });

    ctx.evm[NET]!.setNative(signer.address, 7n * ETH); // this read is at block 50000
    const res = await api(alice).post(`/wallets/${walletId}/balances/refresh`);
    expect(res.status).toBe(201);
    const eth = res.body.data.wallet.accounts[0].assets.find((a: { networkId: string; symbol: string }) => a.networkId === NET && a.symbol === "ETH");
    expect(eth.balance).toMatchObject({ base: (5n * ETH).toString(), atBlock: "60000" });
  });

  it("portfolio reports testnet holdings with no invented value", async () => {
    const { walletId } = await addEvmWallet(alice, signer.address);
    ctx.evm[NET]!.setNative(signer.address, ETH);
    await api(alice).post(`/wallets/${walletId}/balances/refresh`);
    const s = (await api(alice).get("/portfolio/summary")).body.data;
    expect(s.total).toBe("0.00");
    const eth = s.holdings.find((h: { networkId: string }) => h.networkId === NET);
    expect(eth).toMatchObject({ value: null, price: null, valueUnavailableReason: "TESTNET_NO_MARKET_VALUE", marketId: "ethereum" });
    expect(s.pnl).toMatchObject({ value: null, reason: "COST_BASIS_NOT_TRACKED" });
    const h = (await api(alice).get("/portfolio/history?range=1M")).body.data;
    expect(h).toMatchObject({ available: false, reason: "INSUFFICIENT_HISTORY", points: [] });
  });

  it("removing a wallet is a soft delete and is scoped to the owner", async () => {
    const { walletId } = await addEvmWallet(alice, signer.address);
    const bob = await signUp(ctx, "bob@example.com");
    expect((await api(bob).get(`/wallets/${walletId}`)).status).toBe(404);
    expect((await api(bob).del(`/wallets/${walletId}`)).status).toBe(404);
    const del = await api(alice).del(`/wallets/${walletId}`);
    expect(del.body.data.note).toMatch(/funds stay on-chain/i);
    expect((await api(alice).get("/wallets")).body.data).toEqual([]);
    expect(await ctx.prisma.wallet.count({ where: { id: walletId } })).toBe(1);
  });
});

describe("security center", () => {
  it("lists sessions and devices; removing a device signs it out", async () => {
    const second = request.agent(ctx.app.getHttpServer());
    const login = await second.post("/api/v1/auth/login").send({ email: "alice@example.com", password: PASSWORD });
    const code = ctx.mail.latest("alice@example.com", "login-otp")!.vars!.code!;
    await second.post("/api/v1/auth/login/verify").send({ challengeId: login.body.data.challengeId, code });
    expect((await second.get("/api/v1/users/me")).status).toBe(200);

    const sessions = (await api(alice).get("/security/sessions")).body.data;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const devices = (await api(alice).get("/security/devices")).body.data;
    const other = devices.find((d: { current: boolean }) => !d.current);
    expect(other.location).toBeNull();
    expect((await api(alice).del(`/security/devices/${other.id}`)).status).toBe(200);
    expect((await second.get("/api/v1/users/me")).status).toBe(401);
    const current = devices.find((d: { current: boolean }) => d.current);
    expect((await api(alice).del(`/security/devices/${current.id}`)).status).toBe(422);
  });

  it("overview lists checks with their basis and no composite score", async () => {
    const o = (await api(alice).get("/security/overview")).body.data;
    expect(o.checklist.map((c: { id: string }) => c.id)).toEqual(["email_verified", "new_device_check", "backup_confirmed", "unlimited_approvals", "addresses_verified"]);
    expect(o.checklist.find((c: { id: string }) => c.id === "backup_confirmed").basis).toBe("self_reported");
    expect(JSON.stringify(o)).not.toMatch(/score/i);
  });

  it("discovers approvals from logs, reads live allowances, and revokes only via a confirmed on-chain tx", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    fake.setNative(signer.address, ETH);
    const usdc = (await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } })).contractAddress!;
    const spender = "0x000000000000000000000000000000000000dead";
    fake.code.add(usdc);
    fake.approvalLogs.push({ token: usdc, owner: signer.address.toLowerCase(), spender, block: 49_000n });
    fake.allowances.set(`${usdc}:${signer.address.toLowerCase()}:${spender}`, (1n << 256n) - 1n);

    const scan = await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 });
    expect(scan.status).toBe(200);
    expect(scan.body.data.discovered).toBe(1);
    const appr = scan.body.data.approvals[0];
    expect(appr).toMatchObject({ status: "active", token: { symbol: "USDC" }, allowance: { unlimited: true, formatted: "unlimited" } });
    expect(appr.riskIndicators.map((i: { code: string }) => i.code)).toEqual(["UNLIMITED", "UNLABELLED_SPENDER"]);

    const prep = await api(alice).post(`/security/approvals/${appr.id}/revoke`, {});
    expect(prep.status).toBe(200);
    const call = decodeFunctionData({ abi: erc20Abi, data: prep.body.data.unsignedTransaction.data });
    expect(call).toMatchObject({ functionName: "approve", args: [expect.stringMatching(/dead$/i), 0n] });
    expect(prep.body.data.analysis.riskIndicators.map((i: { code: string }) => i.code)).toContain("APPROVAL_REVOCATION");
    // Preparing is not revoking.
    expect((await api(alice).get("/security/approvals")).body.data[0].status).toBe("active");

    const signed = await signUnsigned(signer, prep.body.data.unsignedTransaction);
    const tx = (await api(alice).post("/transactions/submit", { intentId: prep.body.data.intentId, signedTransaction: signed })).body.data;
    expect(tx.direction).toBe("approval");
    fake.include(tx.hash);
    fake.mine(2);
    fake.allowances.set(`${usdc}:${signer.address.toLowerCase()}:${spender}`, 0n);
    await ctx.app.get(TxMonitorService).checkOne(tx.id);
    expect((await api(alice).get("/security/approvals")).body.data[0]).toMatchObject({ status: "revoked", allowance: { base: "0", unlimited: false } });
  });
});

describe("approval firewall: NFT operators and Permit2", () => {
  const COLLECTION = "0x00000000000000000000000000000000000c0113";
  const OPERATOR = "0x00000000000000000000000000000000000000be";
  const SPENDER = "0x00000000000000000000000000000000000000ab";
  const owner = () => signer.address.toLowerCase();

  /** Signs and submits a prepared revoke, then confirms it after `onChain` changes the chain state. */
  async function revoke(id: string, onChain: () => void) {
    const fake = ctx.evm[NET]!;
    const prep = (await api(alice).post(`/security/approvals/${id}/revoke`, {})).body.data;
    const signed = await signUnsigned(signer, prep.unsignedTransaction);
    const tx = (await api(alice).post("/transactions/submit", { intentId: prep.intentId, signedTransaction: signed })).body.data;
    fake.include(tx.hash);
    fake.mine(2);
    onChain();
    await ctx.app.get(TxMonitorService).checkOne(tx.id);
    return (await api(alice).get("/security/approvals")).body.data.find((a: { id: string }) => a.id === id);
  }

  it("discovers an NFT operator approval and revokes it with setApprovalForAll(operator, false)", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    fake.setNative(signer.address, ETH);
    fake.code.add(COLLECTION);
    fake.operatorLogs.push({ collection: COLLECTION, owner: owner(), operator: OPERATOR, approved: true, block: 49_500n });
    fake.operatorApprovals.add(`${COLLECTION}:${owner()}:${OPERATOR}`);

    const scan = (await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 })).body.data;
    expect(scan.discovered).toBe(1);
    const appr = scan.approvals[0];
    expect(appr).toMatchObject({ kind: "nft_operator", status: "active", allowance: { formatted: "all items", unlimited: true }, token: { symbol: null } });
    expect(appr.revokeTarget.toLowerCase()).toBe(COLLECTION);
    expect(appr.riskIndicators.map((i: { code: string }) => i.code)).toEqual(["NFT_OPERATOR_ALL", "UNLABELLED_SPENDER"]);

    const prep = (await api(alice).post(`/security/approvals/${appr.id}/revoke`, {})).body.data;
    expect(prep.unsignedTransaction.to.toLowerCase()).toBe(COLLECTION);
    expect(decodeFunctionData({ abi: nftOperatorAbi, data: prep.unsignedTransaction.data })).toMatchObject({ functionName: "setApprovalForAll", args: [expect.stringMatching(/be$/i), false] });
    expect(prep.analysis.riskIndicators.map((i: { code: string }) => i.code)).toContain("APPROVAL_REVOCATION");

    const after = await revoke(appr.id, () => fake.operatorApprovals.delete(`${COLLECTION}:${owner()}:${OPERATOR}`));
    expect(after).toMatchObject({ status: "revoked", allowance: { base: "0", unlimited: false } });
    expect(await ctx.prisma.securityEvent.count({ where: { userId: alice.userId, type: "APPROVAL_REVOKED" } })).toBe(1);
  });

  it("stays active when the operator approval is still set on-chain after the revoke confirms", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    fake.setNative(signer.address, ETH);
    fake.code.add(COLLECTION);
    fake.operatorLogs.push({ collection: COLLECTION, owner: owner(), operator: OPERATOR, approved: true, block: 49_500n });
    fake.operatorApprovals.add(`${COLLECTION}:${owner()}:${OPERATOR}`);
    const appr = (await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 })).body.data.approvals[0];
    const after = await revoke(appr.id, () => undefined); // the chain still reports approved
    expect(after.status).toBe("active");
    expect(await ctx.prisma.securityEvent.count({ where: { userId: alice.userId, type: "APPROVAL_REVOKED" } })).toBe(0);
  });

  it("labels Permit2, discovers Permit2 allowances, and revokes them with lockdown", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    fake.setNative(signer.address, ETH);
    const usdc = (await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } })).contractAddress!;
    fake.code.add(usdc);
    fake.code.add(PERMIT2_ADDRESS);
    // The token is approved to Permit2, and Permit2 holds an allowance for SPENDER.
    fake.approvalLogs.push({ token: usdc, owner: owner(), spender: PERMIT2_ADDRESS, block: 49_000n });
    fake.allowances.set(`${usdc}:${owner()}:${PERMIT2_ADDRESS}`, (1n << 160n) - 1n);
    const expiry = Math.floor(Date.now() / 1000) + 86_400;
    fake.permit2Logs.push({ owner: owner(), token: usdc, spender: SPENDER, amount: (1n << 160n) - 1n, expiration: expiry, block: 49_100n });
    fake.permit2Allowances.set(`${owner()}:${usdc}:${SPENDER}`, { amount: (1n << 160n) - 1n, expiration: expiry });

    const scan = (await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 })).body.data;
    expect(scan.discovered).toBe(2);
    const toPermit2 = scan.approvals.find((a: { kind: string }) => a.kind === "erc20");
    const inPermit2 = scan.approvals.find((a: { kind: string }) => a.kind === "permit2");
    // max uint160 counts as unlimited.
    expect(toPermit2).toMatchObject({ spender: { label: "Permit2 (Uniswap)" }, allowance: { unlimited: true } });
    expect(toPermit2.riskIndicators.map((i: { code: string }) => i.code)).toEqual(["UNLIMITED", "PERMIT2_SPENDER"]);
    expect(inPermit2).toMatchObject({ status: "active", token: { symbol: "USDC" }, allowance: { unlimited: true }, expiresAt: new Date(expiry * 1000).toISOString() });
    expect(inPermit2.revokeTarget.toLowerCase()).toBe(PERMIT2_ADDRESS);
    expect(inPermit2.riskIndicators.map((i: { code: string }) => i.code)).toEqual(["UNLIMITED", "PERMIT2_ALLOWANCE", "UNLABELLED_SPENDER"]);

    const prep = (await api(alice).post(`/security/approvals/${inPermit2.id}/revoke`, {})).body.data;
    expect(prep.unsignedTransaction.to.toLowerCase()).toBe(PERMIT2_ADDRESS);
    const call = decodeFunctionData({ abi: permit2Abi, data: prep.unsignedTransaction.data });
    expect(call.functionName).toBe("lockdown");
    expect(JSON.stringify(call.args).toLowerCase()).toContain(SPENDER.slice(2));
    expect(prep.analysis.riskIndicators.map((i: { code: string }) => i.code)).toContain("APPROVAL_REVOCATION");

    const after = await revoke(inPermit2.id, () => fake.permit2Allowances.set(`${owner()}:${usdc}:${SPENDER}`, { amount: 0n, expiration: expiry }));
    expect(after.status).toBe("revoked");
  });

  it("marks an expired Permit2 allowance as expired, not active or revoked", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    const token = "0x00000000000000000000000000000000000070c0";
    const past = Math.floor(Date.now() / 1000) - 60;
    fake.permit2Logs.push({ owner: owner(), token, spender: SPENDER, amount: 5n, expiration: past, block: 49_100n });
    fake.permit2Allowances.set(`${owner()}:${token}:${SPENDER}`, { amount: 5n, expiration: past });
    const appr = (await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 })).body.data.approvals[0];
    expect(appr).toMatchObject({ kind: "permit2", status: "expired", allowance: { base: "5", unlimited: false } });
    const o = (await api(alice).get("/security/overview")).body.data;
    expect(o.checklist.find((c: { id: string }) => c.id === "unlimited_approvals").ok).toBe(true);
  });

  it("doesn't read an ERC-721 single-token Approval log as an ERC-20 allowance", async () => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    const fake = ctx.evm[NET]!;
    fake.nftTokenApprovalLogs.push({ collection: COLLECTION, owner: owner(), approved: OPERATOR, tokenId: 7n, block: 49_000n });
    const scan = (await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 })).body.data;
    expect(scan.discovered).toBe(0);
    expect(scan.approvals).toEqual([]);
  });

  // Both are what public testnet providers answer to a log query they won't serve.
  it.each([
    ["a JSON-RPC refusal", () => Object.assign(new Error("Please specify an address in your request"), { code: -32701 })],
    [
      "an HTTP 413 range limit",
      () => Object.assign(new RpcRequestError({ url: "https://rpc.invalid", body: {}, error: { code: -32614, message: "eth_getLogs is limited to a 200 range" } }), { status: 413 }),
    ],
  ])("reports %s on a scan as an unavailable provider", async (_name, error) => {
    const { accountId } = await addEvmWallet(alice, signer.address);
    ctx.evm[NET]!.logsError = error();
    const res = await api(alice).post("/security/approvals/scan", { accountId, networkId: NET, blocks: 5000 });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("RPC_UNAVAILABLE");
  });
});

describe("authorization and admin", () => {
  it("keeps admin routes behind roles and audits suspensions", async () => {
    const bob = await signUp(ctx, "bob@example.com");
    expect((await api(alice).get("/admin/users")).status).toBe(403);
    await ctx.prisma.user.update({ where: { id: alice.userId }, data: { role: "ADMIN" } });
    // A staff role alone isn't enough: the account needs two-step verification (P7-06).
    const noMfa = await api(alice).get("/admin/users");
    expect(noMfa.status).toBe(403);
    expect(noMfa.body.error.code).toBe("ADMIN_MFA_REQUIRED");
    await enableMfa(alice);
    const list = await api(alice).get("/admin/users");
    expect(list.status).toBe(200);
    expect(list.body.data.map((u: { email: string }) => u.email)).toEqual(expect.arrayContaining(["alice@example.com", "bob@example.com"]));

    const sus = await api(alice).patch(`/admin/users/${bob.userId}/status`, { status: "SUSPENDED", reason: "fraud review" });
    expect(sus.status).toBe(200);
    expect((await api(bob).get("/users/me")).status).toBe(401);
    expect(await ctx.prisma.auditLog.count({ where: { action: "admin.user.status", targetId: bob.userId } })).toBe(1);

    await ctx.prisma.user.update({ where: { id: alice.userId }, data: { role: "SUPPORT" } });
    const masked = await api(alice).get("/admin/users");
    expect(masked.body.data.find((u: { id: string }) => u.id === bob.userId).email).toBe("b***@example.com");
    expect((await api(alice).patch(`/admin/users/${bob.userId}/status`, { status: "ACTIVE", reason: "cleared" })).status).toBe(403);
  });

  it("asks an admin to confirm their password before changing an account's status (P7-06)", async () => {
    const bob = await signUp(ctx, "bob@example.com");
    await ctx.prisma.user.update({ where: { id: alice.userId }, data: { role: "ADMIN" } });
    await enableMfa(alice);
    await ctx.prisma.userSession.updateMany({ where: { userId: alice.userId }, data: { authenticatedAt: new Date(Date.now() - 3_600_000) } });
    expect((await api(alice).get("/admin/users")).status).toBe(200); // reading still works
    const stale = await api(alice).patch(`/admin/users/${bob.userId}/status`, { status: "SUSPENDED", reason: "fraud review" });
    expect(stale.status).toBe(403);
    expect(stale.body.error.code).toBe("REAUTHENTICATION_REQUIRED");
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: bob.userId } })).status).toBe("ACTIVE");
  });

  it("never writes credentials or codes to the audit log", async () => {
    const logs = await ctx.prisma.auditLog.findMany();
    const events = await ctx.prisma.securityEvent.findMany();
    const dump = JSON.stringify([logs, events]);
    expect(dump).not.toContain(PASSWORD);
    const code = ctx.mail.latest("alice@example.com", "verify-email")!.vars!.code!;
    expect(dump).not.toContain(`"${code}"`);
  });
});
