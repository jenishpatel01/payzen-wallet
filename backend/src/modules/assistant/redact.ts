import { wordlist } from "@scure/bip39/wordlists/english.js";

const BIP39 = new Set(wordlist);

export interface Redaction {
  text: string;
  /** What was removed, for the user's notice. Never the removed text itself. */
  removed: ("recovery_phrase" | "private_key" | "one_time_code" | "password")[];
}

/**
 * Removes secrets from text before it is sent to the AI provider or stored: recovery phrases
 * (12+ consecutive BIP-39 words), private keys (hex, WIF, base58 keypairs), one-time codes
 * typed next to words like "code" or "OTP", and "password: …". The assistant never needs any of
 * them, and PAYZEN must never hold them.
 */
export function redactSecrets(input: string): Redaction {
  const removed = new Set<Redaction["removed"][number]>();
  let text = input;

  // Recovery phrases: 12 or more wordlist words in a row, separated only by spaces, punctuation or list numbers ("1. abandon 2. ability …").
  // Only that span is replaced; the rest of the message is left exactly as typed.
  const words = [...text.matchAll(/[A-Za-z]+/g)];
  const spans: [number, number][] = [];
  let runStart = -1;
  for (let i = 0; i <= words.length; i++) {
    const w = words[i];
    const inList = !!w && BIP39.has(w[0].toLowerCase());
    const joined = inList && runStart >= 0 && /^[\s\d,.;:\-_|/()#]+$/.test(text.slice(words[i - 1]!.index! + words[i - 1]![0].length, w.index));
    if (inList && (runStart < 0 || !joined)) {
      if (runStart >= 0 && i - runStart >= 12) spans.push([words[runStart]!.index!, words[i - 1]!.index! + words[i - 1]![0].length]);
      runStart = i;
    } else if (!inList) {
      if (runStart >= 0 && i - runStart >= 12) spans.push([words[runStart]!.index!, words[i - 1]!.index! + words[i - 1]![0].length]);
      runStart = -1;
    }
  }
  for (const [a, b] of spans.reverse()) {
    removed.add("recovery_phrase");
    text = text.slice(0, a) + "[recovery phrase removed]" + text.slice(b);
  }

  const sub = (re: RegExp, kind: Redaction["removed"][number], label: string) => {
    text = text.replace(re, () => {
      removed.add(kind);
      return label;
    });
  };
  // 32-byte hex keys (EVM/TRON), with or without 0x. Addresses (20 bytes) and tx hashes
  // (also 32 bytes) look alike; hashes are public, but erring on the side of removal is safe.
  sub(/\b(?:0x)?[0-9a-fA-F]{64}\b/g, "private_key", "[private key removed]");
  // Bitcoin WIF (51–52 chars starting 5/K/L) and Solana base58 keypairs (87–88 chars).
  sub(/\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g, "private_key", "[private key removed]");
  sub(/\b[1-9A-HJ-NP-Za-km-z]{86,88}\b/g, "private_key", "[private key removed]");
  // Extended private keys.
  sub(/\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{100,112}\b/g, "private_key", "[private key removed]");
  // One-time codes: 4–8 digits within a few words of "code", "otp", "2fa", "pin" or "verification".
  sub(/\b(?:code|otp|2fa|pin|passcode|verification)\b[^\d\n]{0,20}\d{4,8}\b|\b\d{4,8}\b(?=[^\d\n]{0,20}\b(?:code|otp|2fa)\b)/gi, "one_time_code", "[code removed]");
  // "password: hunter2", "pwd = …"
  sub(/\b(?:password|passphrase|pwd)\b\s*(?:is|:|=)\s*\S+/gi, "password", "[password removed]");

  return { text, removed: [...removed] };
}
