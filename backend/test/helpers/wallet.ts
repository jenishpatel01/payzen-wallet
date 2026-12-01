import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Hex } from "viem";
import { api, type Session, type TestContext } from "./app.js";

/**
 * Test-only signer standing in for the user's wallet. The key exists only in
 * the test process; the backend under test never receives it.
 */
export const newSigner = () => privateKeyToAccount(generatePrivateKey());

export function signUnsigned(account: PrivateKeyAccount, u: Record<string, unknown>, tamper: Partial<{ value: bigint; to: Hex; chainId: number }> = {}) {
  return account.signTransaction({
    type: "eip1559",
    chainId: tamper.chainId ?? Number(u.chainId),
    to: tamper.to ?? (u.to as Hex),
    value: tamper.value ?? BigInt(String(u.value)),
    data: u.data as Hex,
    nonce: Number(u.nonce),
    gas: BigInt(String(u.gas)),
    maxFeePerGas: BigInt(String(u.maxFeePerGas)),
    maxPriorityFeePerGas: BigInt(String(u.maxPriorityFeePerGas)),
  });
}

/** Creates a wallet for `address` and returns its first account id. */
export async function addEvmWallet(s: Session, address: string, name = "Main Wallet") {
  const res = await api(s).post("/wallets", { name, kind: "SELF_CUSTODY_CREATED", connector: "payzen-local", backupConfirmed: true, accounts: [{ family: "EVM", address }] });
  if (res.status !== 201) throw new Error(`wallet create failed ${res.status} ${JSON.stringify(res.body)}`);
  return { walletId: res.body.data.id as string, accountId: res.body.data.accounts[0].id as string };
}

export async function assetId(ctx: TestContext, networkId: string, symbol: string) {
  return (await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId, symbol } })).id;
}

export const ETH = 10n ** 18n;
