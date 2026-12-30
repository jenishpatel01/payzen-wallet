import * as ImagePicker from "expo-image-picker";
import { ImageManipulator } from "expo-image-manipulator";
import { AVATAR_PRESETS, isPreset, PRESET_KEYS } from "@/lib/avatar-presets";
import { avatarSource, pickAvatar, squareCrop } from "@/lib/avatar";

// Hoisted above the imports by babel-jest.
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: "jpeg" } }));

describe("avatar helpers", () => {
  it("keeps the largest centred square", () => {
    expect(squareCrop(1600, 900)).toEqual({ originX: 350, originY: 0, width: 900, height: 900 });
    expect(squareCrop(300, 1200)).toEqual({ originX: 0, originY: 450, width: 300, height: 300 });
  });

  it("only loads pictures from the PAYZEN API", () => {
    expect(avatarSource("/api/v1/avatars/abc", "http://192.168.1.5:4100")).toBe("http://192.168.1.5:4100/api/v1/avatars/abc");
    expect(avatarSource("https://tracker.example/pixel.png", "http://192.168.1.5:4100")).toBeNull();
    expect(avatarSource("/api/v1/avatars/abc", "")).toBeNull();
    expect(avatarSource(null, "http://x")).toBeNull();
  });

  it("knows the same built-in avatars as the server", () => {
    expect(PRESET_KEYS).toEqual(["emerald", "mint", "obsidian", "silver", "aurora", "ocean", "sunrise", "dusk", "forest", "prism", "orbit", "paper"]);
    expect(isPreset("aurora")).toBe(true);
    expect(isPreset("toString")).toBe(false);
    for (const p of Object.values(AVATAR_PRESETS)) expect(p.from).toMatch(/^#[0-9A-F]{6}$/i);
  });
});

describe("pickAvatar", () => {
  const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;
  const manipulate = ImageManipulator.manipulate as jest.Mock;

  it("returns null when the person cancels", async () => {
    launch.mockResolvedValueOnce({ canceled: true, assets: null });
    await expect(pickAvatar()).resolves.toBeNull();
    expect(manipulate).not.toHaveBeenCalled();
  });

  it("asks for a square edit, crops and shrinks to a 512 px JPEG without EXIF", async () => {
    launch.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///p.jpg", width: 3000, height: 2000 }] });
    const saveAsync = jest.fn().mockResolvedValue({ base64: "QUJD" });
    const ctx = { crop: jest.fn(), resize: jest.fn(), renderAsync: jest.fn().mockResolvedValue({ saveAsync }) };
    ctx.crop.mockReturnValue(ctx);
    ctx.resize.mockReturnValue(ctx);
    manipulate.mockReturnValueOnce(ctx);

    await expect(pickAvatar()).resolves.toBe("QUJD");
    expect(launch).toHaveBeenLastCalledWith(expect.objectContaining({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], exif: false }));
    expect(ctx.crop).toHaveBeenCalledWith({ originX: 500, originY: 0, width: 2000, height: 2000 });
    expect(ctx.resize).toHaveBeenCalledWith({ width: 512, height: 512 });
    expect(saveAsync).toHaveBeenCalledWith({ format: "jpeg", compress: 0.85, base64: true });
  });
});
