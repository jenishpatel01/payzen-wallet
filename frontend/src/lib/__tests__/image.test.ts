import { describe, expect, it } from "vitest";
import { clampOffset, coverScale, sourceRect } from "../image";

const wide = { width: 1600, height: 900 };

describe("avatar crop maths", () => {
  it("fills the viewport with the shorter side", () => {
    expect(coverScale(wide, 256)).toBeCloseTo(256 / 900);
    expect(coverScale({ width: 300, height: 1200 }, 300)).toBe(1);
  });

  it("centres the crop by default", () => {
    const r = sourceRect(wide, 256, 1, { x: 0, y: 0 });
    expect(r.size).toBeCloseTo(900);
    expect(r.x).toBeCloseTo(350);
    expect(r.y).toBeCloseTo(0);
  });

  it("never lets an edge of the picture show", () => {
    // At zoom 1 a wide picture can move sideways only, by half its extra width.
    const maxX = (1600 * (256 / 900) - 256) / 2;
    expect(clampOffset(wide, 256, 1, { x: 10_000, y: 50 })).toEqual({ x: maxX, y: 0 });
    expect(clampOffset(wide, 256, 1, { x: -10_000, y: -50 })).toEqual({ x: -maxX, y: 0 });
    const r = sourceRect(wide, 256, 1, { x: 10_000, y: 0 });
    expect(r.x).toBeCloseTo(0); // dragged right → shows the left edge
  });

  it("zooming in takes a smaller square around the same point", () => {
    const r = sourceRect(wide, 256, 2, { x: 0, y: 0 });
    expect(r.size).toBeCloseTo(450);
    expect(r.x + r.size / 2).toBeCloseTo(800);
    expect(r.y + r.size / 2).toBeCloseTo(450);
    const moved = sourceRect(wide, 256, 2, { x: 0, y: -64 }); // dragged up → shows lower down
    expect(moved.y).toBeGreaterThan(r.y);
    expect(moved.y + moved.size).toBeLessThanOrEqual(900);
  });
});
