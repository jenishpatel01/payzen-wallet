// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const usersApi = vi.hoisted(() => ({ uploadAvatar: vi.fn(), setAvatarPreset: vi.fn(), removeAvatar: vi.fn(), updateProfile: vi.fn() }));
vi.mock("@/lib/api/endpoints", () => ({ usersApi }));
vi.mock("@/lib/api/client", async (orig) => ({ ...(await orig<typeof import("@/lib/api/client")>()), BACKEND_ENABLED: true }));

const { ProfileEditorSheet } = await import("../profile-editor");
const { useProfile } = await import("@/lib/store/profile");

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  for (const f of Object.values(usersApi)) f.mockReset();
  usersApi.updateProfile.mockResolvedValue({});
  useProfile.setState({ name: "Ada Lovelace", email: "ada@example.com", bio: "", location: "", avatar: "/api/v1/avatars/old", avatarPreset: null, editorOpen: true });
});
afterEach(cleanup);

const settle = () => new Promise((r) => setTimeout(r, 60));

describe("profile editor (live)", () => {
  it("switches to a built-in avatar on the server", async () => {
    usersApi.setAvatarPreset.mockResolvedValue({ avatarUrl: null, avatarPreset: "aurora" });
    const user = userEvent.setup();
    render(<ProfileEditorSheet />);
    await settle();
    await user.click(screen.getByRole("button", { name: "Choose avatar" }));
    await user.click(screen.getByRole("button", { name: "Aurora avatar" }));
    expect(screen.getByRole("button", { name: "Aurora avatar" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(usersApi.setAvatarPreset).toHaveBeenCalledWith("aurora"));
    expect(usersApi.uploadAvatar).not.toHaveBeenCalled();
    expect(useProfile.getState()).toMatchObject({ avatar: null, avatarPreset: "aurora" });
  });

  it("removes the picture on the server", async () => {
    usersApi.removeAvatar.mockResolvedValue({ avatarUrl: null, avatarPreset: null });
    const user = userEvent.setup();
    render(<ProfileEditorSheet />);
    await settle();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(usersApi.removeAvatar).toHaveBeenCalledTimes(1));
    expect(useProfile.getState()).toMatchObject({ avatar: null, avatarPreset: null });
  });

  it("keeps the old picture and shows the server's reason when saving fails", async () => {
    const { ApiError } = await import("@/lib/api/client");
    usersApi.setAvatarPreset.mockRejectedValue(new ApiError(429, "RATE_LIMITED", "Too many requests"));
    const user = userEvent.setup();
    render(<ProfileEditorSheet />);
    await settle();
    await user.click(screen.getByRole("button", { name: "Choose avatar" }));
    await user.click(screen.getByRole("button", { name: "Mint avatar" }));
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(useProfile.getState()).toMatchObject({ avatar: "/api/v1/avatars/old", avatarPreset: null });
  });

  it("doesn't offer to edit the email here: that needs a code", async () => {
    render(<ProfileEditorSheet />);
    await settle();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.getByText(/Settings → Account/)).toBeTruthy();
  });

  it("refuses non-image files before cropping", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<ProfileEditorSheet />);
    await settle();
    await user.upload(document.getElementById("avatar-file") as HTMLInputElement, new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/PNG, JPG, WebP or GIF/);
    expect(usersApi.uploadAvatar).not.toHaveBeenCalled();
  });
});
