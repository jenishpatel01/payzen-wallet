/** Pure recipient format checks (instant feedback before the backend validates and resolves). */
const EVM = /^0x[a-fA-F0-9]{40}$/;
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BTC = /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/;
const USERNAME = /^@[a-z0-9_.]{3,20}$/i;

export function checkRecipientFormat(value: string, family: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (USERNAME.test(v)) return null;
  if (family === "evm" && !EVM.test(v)) return SOL.test(v) ? "That's a Solana address. This network uses 0x… addresses." : "Not a valid address for this network.";
  if (family === "solana" && !SOL.test(v)) return EVM.test(v) ? "That's an EVM (0x…) address. Solana uses a different format." : "Not a valid Solana address.";
  if (family === "bitcoin" && !BTC.test(v)) return "Not a valid Bitcoin address.";
  return null;
}

