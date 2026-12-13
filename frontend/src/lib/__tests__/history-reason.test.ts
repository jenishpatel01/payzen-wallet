import { describe, expect, it } from "vitest";
import { historyReasonText } from "@/lib/history-reason";

describe("historyReasonText", () => {
  it("explains the known server code in words", () => {
    const text = historyReasonText("INSUFFICIENT_HISTORY");
    expect(text).not.toMatch(/INSUFFICIENT_HISTORY/);
    expect(text).toMatch(/never back-fills/);
  });

  it("never shows an unknown code as it came", () => {
    expect(historyReasonText("SOMETHING_NEW")).not.toMatch(/SOMETHING_NEW/);
  });

  it("keeps a message that is already a sentence, and handles an empty reason", () => {
    expect(historyReasonText("Couldn't load history right now.")).toBe("Couldn't load history right now.");
    expect(historyReasonText(null)).toBe("Not enough priced history yet.");
  });
});
