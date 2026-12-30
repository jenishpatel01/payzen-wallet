import { describe, expect, it } from "vitest";
import { checkUsername, passwordProblems } from "../account-input";

describe("checkUsername", () => {
  it("normalises like the server", () => {
    expect(checkUsername("  @Ada_L ")).toEqual({ username: "ada_l", problem: null });
  });
  it("reports format problems while typing", () => {
    expect(checkUsername("ab").problem).toMatch(/at least 3/i);
    expect(checkUsername("a".repeat(21)).problem).toMatch(/at most 20/i);
    expect(checkUsername("ada-l").problem).toMatch(/a–z, 0–9 and _/);
    expect(checkUsername("").problem).toBeNull();
  });
});

describe("passwordProblems", () => {
  it("accepts a password the server accepts", () => {
    expect(passwordProblems("Correct-Horse-9", "Correct-Horse-9")).toEqual([]);
  });
  it("lists what is missing and checks the confirmation", () => {
    const p = passwordProblems("short", "other");
    expect(p.find((x) => x.field === "next")?.message).toMatch(/at least 10 characters.*upper-case.*number.*symbol/);
    expect(p.find((x) => x.field === "confirm")?.message).toBe("Passwords don't match.");
  });
});
