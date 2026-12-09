import { evaluateProposal, isPairingUri, readPersonalSign, readSendTransaction, readTypedData } from "@/lib/walletconnect/policy";

const TESTNETS = [11155111, 84532, 97, 43113];
const ADDR = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";

describe("WalletConnect session proposals", () => {
  it("shares only enabled EVM testnets and PAYZEN's three methods", () => {
    const d = evaluateProposal({ optionalNamespaces: { eip155: { chains: ["eip155:11155111", "eip155:1", "eip155:97"], methods: ["personal_sign", "eth_sendTransaction", "eth_sign", "wallet_addEthereumChain"], events: [] } } }, TESTNETS);
    expect(d.ok).toBe(true);
    expect(d.chains).toEqual(["eip155:11155111", "eip155:97"]);
    expect(d.unsupported).toEqual(["eip155:1"]);
    expect(d.methods).toEqual(["personal_sign", "eth_sendTransaction"]);
  });

  it("refuses apps that REQUIRE mainnet, another chain family, or a method PAYZEN doesn't allow", () => {
    expect(evaluateProposal({ requiredNamespaces: { eip155: { chains: ["eip155:1"], methods: ["personal_sign"] } } }, TESTNETS)).toMatchObject({ ok: false, reason: expect.stringMatching(/mainnet is disabled/) });
    expect(evaluateProposal({ requiredNamespaces: { solana: { chains: ["solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"] } } }, TESTNETS).ok).toBe(false);
    expect(evaluateProposal({ requiredNamespaces: { eip155: { chains: ["eip155:11155111"], methods: ["eth_sign"] } } }, TESTNETS)).toMatchObject({ ok: false, reason: expect.stringMatching(/eth_sign/) });
    expect(evaluateProposal({ optionalNamespaces: { eip155: { chains: ["eip155:137"] } } }, TESTNETS).ok).toBe(false);
  });
});

describe("WalletConnect requests", () => {
  it("decodes personal_sign text and flags unreadable or hidden-character messages", () => {
    const hex = `0x${Buffer.from("Sign in to Example").toString("hex")}`;
    expect(readPersonalSign([hex, ADDR])).toMatchObject({ address: ADDR, text: "Sign in to Example" });
    expect(readPersonalSign([`0x${"ff".repeat(32)}`, ADDR]).text).toBeNull();
    const rtl = `0x${Buffer.from("pay \u202Eevil").toString("hex")}`;
    expect(readPersonalSign([rtl, ADDR]).text).toBeNull();
    expect(() => readPersonalSign(["hi", "not-an-address"])).toThrow();
  });

  it("flags permit-style typed data as dangerous and checks the network", () => {
    const permit = { domain: { name: "USD Coin", chainId: 11155111, verifyingContract: ADDR }, types: { Permit: [{ name: "spender", type: "address" }] }, primaryType: "Permit", message: { spender: ADDR, value: "1" } };
    const r = readTypedData([ADDR, JSON.stringify(permit)], [11155111]);
    expect(r.dangerous).toBe(true);
    expect(r.chainId).toBe(11155111);
    const login = readTypedData([ADDR, { domain: { name: "App", chainId: 11155111 }, types: { Login: [{ name: "nonce", type: "string" }] }, primaryType: "Login", message: { nonce: "1" } }], [11155111]);
    expect(login.dangerous).toBe(false);
  });

  it("refuses typed data for a network outside the session or this build's testnets (P7-04)", () => {
    const permit = { domain: { name: "USD Coin", chainId: 1, verifyingContract: ADDR }, types: { Permit: [{ name: "spender", type: "address" }] }, primaryType: "Permit", message: { spender: ADDR, value: "1" } };
    // A mainnet permit requested over a testnet session: valid off-chain, so it must never be signed.
    expect(() => readTypedData([ADDR, permit], [11155111])).toThrow(/Ethereum mainnet.*test networks only/);
    // Even if a session somehow included mainnet, this build doesn't sign for it.
    expect(() => readTypedData([ADDR, permit], [1])).toThrow(/test networks only/);
    // No chain id in the domain: replayable on any chain that has the verifying contract.
    const { chainId: _drop, ...noChain } = permit.domain;
    expect(() => readTypedData([ADDR, { ...permit, domain: noChain }], [11155111])).toThrow(/doesn't say which network/);
    expect(() => readTypedData([ADDR, { ...permit, domain: { ...permit.domain, chainId: "0x1" } }], [11155111])).toThrow();
  });

  it("reads eth_sendTransaction without trusting the app's gas or fees", () => {
    expect(readSendTransaction([{ from: ADDR, to: ADDR, data: "0x095ea7b3", value: "0x10", gas: "0x1", gasPrice: "0x999" }])).toEqual({ from: ADDR, to: ADDR, data: "0x095ea7b3", valueBase: "16" });
    expect(() => readSendTransaction([{ from: ADDR, data: "0x60806040" }])).toThrow(/Contract creation/);
    expect(() => readSendTransaction([{ from: ADDR, to: ADDR, data: "0x123" }])).toThrow();
  });

  it("recognises WalletConnect v2 pairing links only", () => {
    const uri = `wc:${"a".repeat(64)}@2?relay-protocol=irn&symKey=${"b".repeat(64)}`;
    expect(isPairingUri(uri)).toBe(true);
    expect(isPairingUri(`wc:${"a".repeat(64)}@1?bridge=x&key=y`)).toBe(false);
    expect(isPairingUri("https://example.com")).toBe(false);
  });
});
