"use client";

import { decryptPhrase, encryptPhrase, VaultError, type VaultRecord } from "./vault-crypto";
import { checkEvmTransaction, checkOwnershipMessage, type SigningIntent } from "./intent";
import { evmAddressForPhrase, signEvmWithPhrase, signMessageWithPhrase, type UnsignedEvmTx } from "./keys";

/**
 * Encrypted wallet vaults in IndexedDB (database "payzen-vault", one record
 * per backend wallet id). Only ciphertext is stored; never localStorage,
 * never the backend. A phrase is decrypted in memory for a single operation
 * and the reference is dropped straight after.
 *
 * Threat model (also in docs/wallet-connection.md): this protects a copied
 * vault with the wallet password. It cannot protect a page that is already
 * running malicious script (XSS); the CSP and dependency hygiene matter for that.
 */

const DB = "payzen-vault";
const STORE = "vaults";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new VaultError("UNSUPPORTED", "This browser can't store an encrypted wallet."));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new VaultError("UNSUPPORTED", "Couldn't open this browser's wallet storage."));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    t.oncomplete = () => d.close();
  });
}

export const loadVault = (walletId: string) => tx<VaultRecord | undefined>("readonly", (s) => s.get(walletId) as IDBRequest<VaultRecord | undefined>);
export const hasVault = async (walletId: string) => !!(await loadVault(walletId).catch(() => undefined));
export const deleteVault = (walletId: string) => tx("readwrite", (s) => s.delete(walletId));

/** Stores an already-encrypted record (used when the wallet id is only known after registering the address). */
export const storeVaultRecord = (walletId: string, record: VaultRecord) => tx("readwrite", (s) => s.put(record, walletId));

/** Encrypts and stores the phrase for a wallet. Returns the derived public address. */
export async function saveVault(walletId: string, phrase: string, password: string) {
  const address = evmAddressForPhrase(phrase);
  const record = await encryptPhrase(phrase, password, address);
  await tx("readwrite", (s) => s.put(record, walletId));
  return address;
}

async function withPhrase<R>(walletId: string, password: string, fn: (phrase: string) => Promise<R>): Promise<R> {
  const record = await loadVault(walletId);
  if (!record) throw new VaultError("NO_VAULT", "This wallet's keys aren't in this browser. Import it with your recovery phrase to sign here.");
  let phrase: string | null = await decryptPhrase(record, password);
  try {
    return await fn(phrase);
  } finally {
    phrase = null;
  }
}

/**
 * Signs a backend-prepared EVM transaction after the user typed the wallet password. The intent
 * is checked before the vault is decrypted, so a mismatched transaction never unlocks the key.
 */
export async function signEvmTransaction(walletId: string, password: string, unsigned: UnsignedEvmTx, expectedFrom: string, intent: SigningIntent) {
  checkEvmTransaction(unsigned as unknown as Record<string, unknown>, intent);
  return withPhrase(walletId, password, (p) => signEvmWithPhrase(p, unsigned, expectedFrom, intent));
}

/** Signs PAYZEN's ownership challenge; any other message is refused before the vault is decrypted. */
export async function signOwnershipMessage(walletId: string, password: string, message: string, expected: { address: string; accountId: string }) {
  checkOwnershipMessage(message, expected);
  return withPhrase(walletId, password, (p) => signMessageWithPhrase(p, message));
}

/** Explicit "show my recovery phrase" request. */
export const revealPhrase = (walletId: string, password: string) => withPhrase(walletId, password, async (p) => p.split(" "));
