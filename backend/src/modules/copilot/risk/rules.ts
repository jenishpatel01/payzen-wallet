import type { RiskFacts, RiskIndicator, RiskLevel, RiskRule, Severity } from "./types.js";

const isTransfer = (f: RiskFacts) => f.action === "native_transfer" || f.action === "token_transfer";
const grants = (f: RiskFacts) => f.permissions.filter((p) => !p.revokes);

/**
 * Every rule the engine runs, in output order. Severity guide:
 * - critical: verified facts that together almost always mean loss, or a provider's confirmed listing
 * - high: verified dangerous permission or loss, or a strong scam pattern
 * - medium: a permission or call that needs the user's attention
 * - low / info: context
 * Heuristic rules say so in `basis`; none of them blocks anything.
 */
export const RULES: readonly RiskRule[] = [
  {
    id: "permission.revoke",
    description: "The call removes a spending permission",
    evaluate: (f) =>
      f.permissions.some((p) => p.revokes)
        ? [{ code: "APPROVAL_REVOCATION", severity: "info", basis: "verified", message: "This removes a spending permission (revokes an approval)." }]
        : [],
  },
  {
    id: "permission.grant",
    description: "The call grants a token allowance, an NFT operator approval or a Permit2 allowance",
    evaluate: (f) =>
      grants(f).map((p) => {
        if (p.kind === "operator_all")
          return { code: "OPERATOR_APPROVAL_ALL", severity: "high", basis: "verified", message: "Lets the operator move every NFT in this collection from your wallet, including ones you receive later.", recommendation: "Only approve marketplaces you use and trust. Revoke it in the Approval Firewall when you're done." };
        if (p.kind === "permit2_allowance")
          return {
            code: "PERMIT2_APPROVAL",
            severity: p.unlimited ? "high" : "medium",
            basis: "verified",
            message: `Lets the spender move ${p.unlimited ? "an unlimited amount" : "up to the amount shown"} of this token through Permit2${p.expiration ? ` until ${new Date(p.expiration * 1000).toISOString()}` : ""}.`,
            recommendation: "Prefer a limited amount and a short expiry.",
          };
        if (p.kind === "permit")
          return { code: "PERMIT_SUBMISSION", severity: p.unlimited ? "high" : "medium", basis: "verified", message: `Submits a signed permit that gives the spender ${p.unlimited ? "an unlimited" : "a"} token allowance.` };
        return p.unlimited
          ? { code: "UNLIMITED_APPROVAL", severity: "high", basis: "verified", message: "Grants an unlimited allowance: the spender can move all of this token, now and later, until revoked.", recommendation: "Approve only the amount you need, or revoke afterwards." }
          : { code: "TOKEN_APPROVAL", severity: "medium", basis: "verified", message: "Grants another address permission to spend this token up to the amount shown." };
      }),
  },
  {
    id: "permission.to_non_contract",
    description: "A permission is granted to an address with no contract code",
    evaluate: (f) => {
      const p = grants(f)[0];
      if (!p || f.recipientIsContract !== false || f.ownAccount) return [];
      // An unlimited or collection-wide permission to a plain wallet: the holder of that key can
      // take everything. Legitimate apps grant permissions to contracts.
      if (p.unlimited || p.kind === "operator_all")
        return [
          {
            code: "UNLIMITED_PERMISSION_TO_WALLET",
            severity: "critical",
            basis: "verified",
            message: "This gives a regular wallet (no contract code), not an app contract, permission to take all of this asset. Wallet drainers use exactly this.",
            recommendation: "Don't sign unless you control that wallet yourself.",
          },
        ];
      return [{ code: "APPROVAL_TO_EOA", severity: "high", basis: "heuristic", message: "The spender is a regular wallet, not a contract. Legitimate apps almost always use contracts." }];
    },
  },
  {
    id: "call.transfer_from",
    description: "The call moves tokens with an existing allowance",
    evaluate: (f) => (f.decodedFunction === "transferFrom" ? [{ code: "TRANSFER_FROM", severity: "medium", basis: "verified", message: "Moves tokens using an existing allowance." }] : []),
  },
  {
    id: "call.undecoded",
    description: "The contract call couldn't be decoded",
    evaluate: (f) =>
      f.undecodedCall
        ? [{ code: "UNDECODED_CALL", severity: "medium", basis: "heuristic", message: "PAYZEN can't decode this contract call. Make sure you trust the app that requested it." }]
        : [],
  },
  {
    id: "recipient.new",
    description: "First transfer to this address from PAYZEN",
    evaluate: (f) =>
      isTransfer(f) && !f.contactName && !f.ownAccount && !f.previouslyPaid
        ? [{ code: "NEW_RECIPIENT", severity: "low", basis: "verified", message: "You haven't sent to this address from PAYZEN before.", recommendation: "Check the full address with the recipient through another channel." }]
        : [],
  },
  {
    id: "recipient.lookalike",
    description: "The address starts and ends like a known address but differs (address poisoning)",
    evaluate: (f) =>
      f.lookalikeOf
        ? [
            {
              code: "ADDRESS_LOOKALIKE",
              severity: "high",
              basis: "heuristic",
              message: `This address starts and ends like ${f.lookalikeOf}'s but is different. This is a common scam (address poisoning).`,
              recommendation: "Check every character, or pick the address from your contacts instead of your history.",
            },
          ]
        : [],
  },
  {
    id: "transfer.to_token_contract",
    description: "Tokens sent to the token's own contract",
    evaluate: (f) =>
      f.action === "token_transfer" && f.recipient === (f.asset?.contractAddress ?? f.to)
        ? [{ code: "SEND_TO_TOKEN_CONTRACT", severity: "high", basis: "verified", message: "You're sending tokens to the token's own contract. They will most likely be lost." }]
        : [],
  },
  {
    id: "transfer.large_share",
    description: "More than 80% of the balance of this asset",
    evaluate: (f) =>
      f.asset && f.amountBase !== null && f.balanceBase && f.balanceBase > 0n && f.amountBase * 100n > f.balanceBase * 80n
        ? [{ code: "LARGE_SHARE_OF_BALANCE", severity: "low", basis: "verified", message: `This moves ${Number((f.amountBase * 100n) / f.balanceBase)}% of your ${f.asset.symbol} on ${f.network.name}.` }]
        : [],
  },
  {
    id: "transfer.native_to_contract",
    description: "Native currency sent straight to a contract",
    evaluate: (f) =>
      f.action === "native_transfer" && f.recipientIsContract === true
        ? [{ code: "NATIVE_TO_CONTRACT", severity: "info", basis: "verified", message: "The destination is a contract. Make sure it's meant to receive funds directly." }]
        : [],
  },
  {
    id: "threat_intel",
    description: "The configured threat-intelligence provider lists an address involved",
    evaluate: (f) =>
      f.threats.map((t) =>
        t.confidence === "confirmed"
          ? {
              code: "THREAT_LISTED",
              severity: "critical",
              basis: "verified",
              message: `${f.threatProvider} lists ${t.address} as ${t.category}: ${t.description}`,
              recommendation: "Don't sign. If you think the listing is wrong, check the provider's reference first.",
            }
          : { code: "THREAT_SUSPECTED", severity: "medium", basis: "heuristic", message: `${f.threatProvider} flags ${t.address} as possibly ${t.category}: ${t.description} This is not a confirmed listing.` },
      ),
  },
];

/** Runs every rule; a rule that throws is reported as a limitation, never as "no risk". */
export function evaluateRules(facts: RiskFacts, rules: readonly RiskRule[] = RULES): { indicators: RiskIndicator[]; failedRules: string[] } {
  const indicators: RiskIndicator[] = [];
  const failedRules: string[] = [];
  for (const rule of rules) {
    try {
      for (const i of rule.evaluate(facts)) indicators.push({ ...i, rule: rule.id });
    } catch {
      failedRules.push(rule.id);
    }
  }
  return { indicators, failedRules };
}

const RANK: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

/** The highest severity among the indicators (info counts as low). */
export function levelOf(indicators: readonly { severity: Severity }[]): RiskLevel {
  const top = indicators.reduce((m, i) => Math.max(m, RANK[i.severity]), 1);
  return (["low", "low", "medium", "high", "critical"] as const)[top]!;
}
