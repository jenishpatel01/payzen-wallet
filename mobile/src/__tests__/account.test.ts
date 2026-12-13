import { ApiError } from "@/lib/api/client";
import { checkUsername, passwordProblems } from "@/lib/account-input";
import { withReauth } from "@/lib/reauth";

describe("account input", () => {
  it("normalises usernames like the server and reports format problems", () => {
    expect(checkUsername("  @Ada_L ")).toEqual({ username: "ada_l", problem: null });
    expect(checkUsername("ab").problem).toMatch(/at least 3/i);
    expect(checkUsername("ada-l").problem).toMatch(/a–z, 0–9 and _/);
  });

  it("checks new passwords against the server's rules", () => {
    expect(passwordProblems("Correct-Horse-9", "Correct-Horse-9")).toEqual([]);
    const p = passwordProblems("password", "Password");
    expect(p.find((x) => x.field === "next")?.message).toMatch(/upper-case.*number.*symbol/);
    expect(p.find((x) => x.field === "confirm")).toBeDefined();
  });
});

describe("withReauth", () => {
  const required = () => new ApiError(403, "REAUTHENTICATION_REQUIRED", "Confirm it's you");

  it("runs the call once when no sign-in check is needed", async () => {
    const fn = jest.fn().mockResolvedValue("ok");
    const ask = jest.fn();
    await expect(withReauth(fn, ask)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks the user to confirm and retries once", async () => {
    const fn = jest.fn().mockRejectedValueOnce(required()).mockResolvedValueOnce("ok");
    const ask = jest.fn().mockResolvedValue(true);
    await expect(withReauth(fn, ask)).resolves.toBe("ok");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up when the user cancels, and never loops", async () => {
    const cancelled = jest.fn().mockRejectedValue(required());
    await expect(withReauth(cancelled, async () => false)).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
    expect(cancelled).toHaveBeenCalledTimes(1);

    const refusedTwice = jest.fn().mockRejectedValue(required());
    await expect(withReauth(refusedTwice, async () => true)).rejects.toMatchObject({ code: "REAUTHENTICATION_REQUIRED" });
    expect(refusedTwice).toHaveBeenCalledTimes(2);
  });

  it("passes other errors straight through", async () => {
    const ask = jest.fn();
    await expect(withReauth(() => Promise.reject(new ApiError(503, "SMS_UNAVAILABLE", "off")), ask)).rejects.toMatchObject({ code: "SMS_UNAVAILABLE" });
    expect(ask).not.toHaveBeenCalled();
  });
});
