/** Server reason codes for a chart that can't be drawn, in words a person can read. */
const REASONS: Record<string, string> = {
  INSUFFICIENT_HISTORY: "PAYZEN records your balance over time and never back-fills earlier performance. The chart appears once there are two recorded points.",
};

/** The server sends a code like INSUFFICIENT_HISTORY; anything already written as a sentence is kept. */
export function historyReasonText(reason: string | null | undefined): string {
  if (!reason) return "Not enough priced history yet.";
  if (REASONS[reason]) return REASONS[reason];
  return /^[A-Z0-9_]+$/.test(reason) ? "There isn't enough recorded history to draw a chart yet." : reason;
}
