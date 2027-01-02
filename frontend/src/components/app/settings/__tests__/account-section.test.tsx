// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api/client";
import type { UserMe } from "@/lib/api/types";

const usersApi = vi.hoisted(() => ({
  me: vi.fn(),
  updateProfile: vi.fn(),
  usernameAvailability: vi.fn(),
  claimUsername: vi.fn(),
  requestEmailChange: vi.fn(),
  confirmEmailChange: vi.fn(),
  cancelEmailChange: vi.fn(),
  phoneCountries: vi.fn(),
  requestPhone: vi.fn(),
  confirmPhone: vi.fn(),
  removePhone: vi.fn(),
  deleteAccount: vi.fn(),
}));
const authApi = vi.hoisted(() => ({ changePassword: vi.fn() }));
vi.mock("@/lib/api/endpoints", () => ({ usersApi }));
vi.mock("@/lib/api/auth", () => ({ authApi }));
const live = vi.hoisted(() => ({ sync: vi.fn(), markSignedOut: vi.fn() }));
vi.mock("@/lib/live/session", () => ({ useLive: { getState: () => live } }));
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const { AccountSection } = await import("../account-section");

const ME: UserMe = {
  id: "u1",
  email: "ada@example.com",
  emailVerified: true,
  status: "active",
  role: "user",
  createdAt: "2026-01-01T00:00:00Z",
  lastLoginAt: null,
  pendingEmail: null,
  phone: { number: null, verified: false, pending: null },
  profile: { username: "ada", displayName: "Ada", firstName: "Ada", lastName: null, nickname: null, bio: null, location: null, country: null, avatarUrl: null },
  settings: null,
};

// jsdom has no layout: the select menu and sheet measure themselves.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  for (const f of [...Object.values(usersApi), ...Object.values(authApi), ...Object.values(live), ...Object.values(router)]) f.mockReset();
  usersApi.me.mockResolvedValue(ME);
});
afterEach(cleanup);

/** A sheet moves focus to its panel 30 ms after opening; a person can't start typing before that. */
const settle = () => new Promise((r) => setTimeout(r, 60));

async function renderLoaded() {
  const user = userEvent.setup();
  render(<AccountSection />);
  await screen.findByLabelText("First name");
  return user;
}

describe("AccountSection", () => {
  it("shows the account as the server returns it", async () => {
    await renderLoaded();
    expect((screen.getByLabelText("First name") as HTMLInputElement).value).toBe("Ada");
    expect(screen.getByText("ada@example.com")).toBeTruthy();
    expect(screen.getByText(/No phone number/)).toBeTruthy();
  });

  it("saves names, sending cleared fields as null", async () => {
    usersApi.updateProfile.mockResolvedValue({ ...ME, profile: { ...ME.profile, firstName: null, nickname: "Countess" } });
    const user = await renderLoaded();
    await user.clear(screen.getByLabelText("First name"));
    await user.type(screen.getByLabelText("Nickname"), "Countess");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(usersApi.updateProfile).toHaveBeenCalledWith({ firstName: null, lastName: null, nickname: "Countess" });
  });

  it("checks a new username with the server and only offers free ones", async () => {
    usersApi.usernameAvailability.mockImplementation(async (u: string) => (u === "bob" ? { username: u, available: false, reason: "taken" } : { username: u, available: true, reason: null }));
    const user = await renderLoaded();
    const field = screen.getByLabelText("@username");
    const claim = () => screen.getByRole("button", { name: "Change username" }) as HTMLButtonElement;

    await user.clear(field);
    await user.type(field, "ad-a");
    expect(screen.getByRole("status").textContent).toMatch(/a–z, 0–9 and _/);
    expect(usersApi.usernameAvailability).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, "Bob");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Someone already has that username."));
    expect(claim().disabled).toBe(true);

    await user.clear(field);
    await user.type(field, "ada_l");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("@ada_l is available."));
    expect(claim().disabled).toBe(false);
  });

  it("changes the email only with the code from the new address, and shows a wrong code", async () => {
    usersApi.requestEmailChange.mockResolvedValue({ pendingEmail: "ada@new.example", expiresAt: "" });
    usersApi.confirmEmailChange.mockRejectedValueOnce(new ApiError(422, "INVALID_CODE", "That code is incorrect or has expired")).mockResolvedValueOnce({ email: "ada@new.example", otherSessionsRevoked: 2 });
    const user = await renderLoaded();

    await user.click(screen.getByRole("button", { name: "Change email" }));
    await settle();
    await user.type(await screen.findByLabelText("New email address"), "ada@new.example");
    await user.click(screen.getByRole("button", { name: "Send code" }));
    expect(usersApi.requestEmailChange).toHaveBeenCalledWith("ada@new.example");

    const code = await screen.findByLabelText("6-digit code from the new address");
    await user.type(code, "111111");
    await waitFor(() => expect(screen.getByText("That code is incorrect or has expired.")).toBeTruthy());
    await user.type(code, "482913");
    await waitFor(() => expect(usersApi.confirmEmailChange).toHaveBeenLastCalledWith("482913"));
  });

  it("says when SMS isn't set up and never shows a code step", async () => {
    usersApi.phoneCountries.mockResolvedValue([{ country: "IN", callingCode: "91", name: "India" }]);
    usersApi.requestPhone.mockRejectedValue(new ApiError(503, "SMS_UNAVAILABLE", "Text messages aren't set up on this server"));
    const user = await renderLoaded();
    await user.click(screen.getByRole("button", { name: "Add number" }));
    await settle();
    await user.type(await screen.findByLabelText("Phone number"), "98765 43210");
    await waitFor(() => expect((screen.getByRole("button", { name: "Send code" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Send code" }));
    expect(usersApi.requestPhone).toHaveBeenCalledWith("IN", "98765 43210");
    expect((await screen.findByRole("alert")).textContent).toMatch(/aren.t set up/);
    expect(screen.queryByLabelText("6-digit code from the text message")).toBeNull();
  });

  it("only sends a password change the server would accept", async () => {
    authApi.changePassword.mockResolvedValue({ changed: true, otherSessionsRevoked: 1 });
    const user = await renderLoaded();
    const submit = () => screen.getByRole("button", { name: "Change password" }) as HTMLButtonElement;
    await user.type(screen.getByLabelText("Current password"), "Old-password-1");
    await user.type(screen.getByLabelText("New password"), "short");
    expect(submit().disabled).toBe(true);
    expect(screen.getByText(/Needs at least 10 characters/)).toBeTruthy();

    await user.clear(screen.getByLabelText("New password"));
    await user.type(screen.getByLabelText("New password"), "Correct-Horse-9");
    await user.type(screen.getByLabelText("Confirm new password"), "Correct-Horse-9");
    expect(submit().disabled).toBe(false);
    await user.click(submit());
    expect(authApi.changePassword).toHaveBeenCalledWith({ currentPassword: "Old-password-1", newPassword: "Correct-Horse-9" });
  });
});

describe("AccountSection: delete account", () => {
  async function openDelete() {
    const user = await renderLoaded();
    await user.click(screen.getByRole("button", { name: "Delete account…" }));
    await settle();
    return user;
  }
  const confirm = () => screen.getByRole("button", { name: "Delete my account" }) as HTMLButtonElement;

  it("needs the password and the recovery-phrase confirmation, then signs out", async () => {
    usersApi.deleteAccount.mockResolvedValue({ deactivated: true });
    const user = await openDelete();
    expect(confirm().disabled).toBe(true);
    await user.type(screen.getByLabelText("Your password"), "Correct-Horse-9");
    expect(confirm().disabled).toBe(true);
    await user.click(screen.getByRole("checkbox"));
    await user.click(confirm());
    expect(usersApi.deleteAccount).toHaveBeenCalledWith("Correct-Horse-9");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(live.markSignedOut).toHaveBeenCalled();
  });

  it("stays signed in and shows why when the password is wrong", async () => {
    usersApi.deleteAccount.mockRejectedValue(new ApiError(422, "INVALID_CREDENTIALS", "Your password is incorrect"));
    const user = await openDelete();
    await user.type(screen.getByLabelText("Your password"), "nope");
    await user.click(screen.getByRole("checkbox"));
    await user.click(confirm());
    expect(await screen.findByText("Your password is incorrect")).toBeTruthy();
    expect(live.markSignedOut).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
