/**
 * Extracts a recipient from a scanned QR: a plain address, an EIP-681 URI
 * (ethereum:0x…@chainId[/transfer?address=0x…&uint256=…]) or a Solana Pay URI
 * (solana:<address>?amount=…). Returns null for anything else.
 * The result is only a suggestion; the send flow validates it again.
 */
export function parsePaymentQr(data: string): { address: string; amount?: string } | null {
  const v = data.trim();
  const m = /^(?:ethereum:|solana:|bitcoin:)?(?:pay-)?([A-Za-z0-9]{26,64})(?:@\d+)?(?:\/\w+)?(?:\?(.*))?$/i.exec(v);
  if (!m?.[1]) return null;
  const q = new URLSearchParams(m[2] ?? "");
  const amount = q.get("amount") ?? undefined;
  return { address: q.get("address") ?? m[1], amount: amount && /^\d+(\.\d+)?$/.test(amount) ? amount : undefined };
}
