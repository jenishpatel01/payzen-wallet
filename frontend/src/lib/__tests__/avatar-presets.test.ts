import { describe, expect, it } from "vitest";
import { AVATAR_PRESETS, isPreset, PRESET_KEYS } from "../avatar-presets";

describe("built-in avatars", () => {
  it("match the server's list", () => {
    expect(PRESET_KEYS).toEqual(["emerald", "mint", "obsidian", "silver", "aurora", "ocean", "sunrise", "dusk", "forest", "prism", "orbit", "paper"]);
    for (const p of Object.values(AVATAR_PRESETS)) expect(p.from).toMatch(/^#[0-9A-F]{6}$/i);
  });
  it("accept only their own keys", () => {
    expect(isPreset("aurora")).toBe(true);
    for (const v of ["toString", "constructor", "__proto__", "", null, 3]) expect(isPreset(v)).toBe(false);
  });
});
