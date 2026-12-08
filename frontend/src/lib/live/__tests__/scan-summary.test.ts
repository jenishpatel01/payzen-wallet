import { describe, expect, it } from "vitest";
import { scanSummary } from "../scan-summary";

describe("scanSummary", () => {
  it("reports a clean scan only when every network was read", () => {
    expect(scanSummary(0, 3, [])).toEqual({ tone: "info", title: "Scan finished", description: "No token approvals found across 3 testnets." });
  });

  it("names the networks it couldn't check", () => {
    const s = scanSummary(0, 3, ["Base Sepolia"]);
    expect(s.title).toBe("Scan incomplete");
    expect(s.description).toBe("No token approvals found on 2 of 3 testnets. Couldn't check Base Sepolia.");
  });

  it("doesn't call it a result when nothing could be read", () => {
    expect(scanSummary(0, 2, ["A", "B"])).toMatchObject({ tone: "danger", title: "Scan failed" });
    expect(scanSummary(0, 0, [])).toMatchObject({ title: "Scan failed" });
  });
});
