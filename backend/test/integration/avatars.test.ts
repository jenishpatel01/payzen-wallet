import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sniffImage } from "../../src/modules/users/avatars.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type TestContext } from "../helpers/app.js";

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: { r: 0, g: 201, b: 135 } } });
const b64 = (b: Buffer) => b.toString("base64");

describe("profile pictures", () => {
  let ctx: TestContext;
  let png: Buffer;
  beforeAll(async () => {
    ctx = await createTestApp();
    png = await solid(800, 600).png().toBuffer();
  });
  afterAll(async () => ctx?.app.close());
  beforeEach(async () => resetDb(ctx.prisma, ctx.app));

  it("stores an upload as a 512×512 WebP and serves it publicly with safe headers", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const res = await api(s).put("/users/me/avatar", { image: b64(png), contentType: "image/png" });
    expect(res.status).toBe(200);
    expect(res.body.data.avatarUrl).toMatch(/^\/api\/v1\/avatars\/[0-9a-f-]{36}$/);
    expect((await api(s).get("/users/me")).body.data.profile).toMatchObject({ avatarUrl: res.body.data.avatarUrl, avatarPreset: null });

    const img = await ctx.http.get(res.body.data.avatarUrl).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("image/webp");
    expect(img.headers["x-content-type-options"]).toBe("nosniff");
    expect(img.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    expect(img.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const meta = await sharp(img.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 512, height: 512 });
  });

  it("drops camera metadata such as location", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const jpeg = await solid(300, 300)
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret-owner", ImageDescription: "home 51.5007N 0.1246W" } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    expect((await api(s).put("/users/me/avatar", { image: b64(jpeg), contentType: "image/jpeg" })).status).toBe(200);
    const row = await ctx.prisma.userAvatar.findUniqueOrThrow({ where: { userId: s.userId } });
    const stored = Buffer.from(row.bytes);
    expect((await sharp(stored).metadata()).exif).toBeUndefined();
    expect(stored.toString("latin1")).not.toContain("secret-owner");
  });

  it("refuses anything that isn't a real, still JPEG, PNG or WebP of a sensible size", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><script>alert(1)</script></svg>');
    const html = Buffer.from("<!doctype html><script>alert(1)</script>");
    const gif = await solid(200, 200).gif().toBuffer();
    const corrupt = Buffer.concat([png.subarray(0, 40), Buffer.alloc(400, 7)]);
    const tiny = await solid(32, 32).png().toBuffer();
    const huge = Buffer.concat([png.subarray(0, 8), Buffer.alloc(1_050_000 - 8, 1)]);
    const bomb = await solid(5200, 5200).png({ compressionLevel: 9 }).toBuffer(); // 27 MP, a few KB on the wire
    const cases: [string, object][] = [
      ["svg declared as png", { image: b64(svg), contentType: "image/png" }],
      ["html declared as jpeg", { image: b64(html), contentType: "image/jpeg" }],
      ["gif declared as png", { image: b64(gif), contentType: "image/png" }],
      ["png declared as jpeg", { image: b64(png), contentType: "image/jpeg" }],
      ["corrupt png", { image: b64(corrupt), contentType: "image/png" }],
      ["too small", { image: b64(tiny), contentType: "image/png" }],
      ["over 1 MB", { image: b64(huge), contentType: "image/png" }],
      ["too many pixels", { image: b64(bomb), contentType: "image/png" }],
    ];
    for (const [name, body] of cases) {
      const res = await api(s).put("/users/me/avatar", body);
      expect(res.status, name).toBe(422);
    }
    expect(await ctx.prisma.userAvatar.count()).toBe(0);
  });

  it("refuses malformed requests before reading any image", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    for (const [name, body] of [
      ["svg type", { image: b64(svg), contentType: "image/svg+xml" }],
      ["not base64", { image: "%%%%not-base64%%%%%%%%", contentType: "image/png" }],
      ["extra field", { image: b64(png), contentType: "image/png", url: "https://evil.example/x.png" }],
    ] as const) {
      const res = await api(s).put("/users/me/avatar", body);
      expect(res.status, name).toBe(422);
    }
    // Uploads count against an hourly limit, failed ones included.
    for (let i = 0; i < 7; i++) await api(s).put("/users/me/avatar", { image: "AAAA", contentType: "image/png" });
    expect((await api(s).put("/users/me/avatar", { image: b64(png), contentType: "image/png" })).status).toBe(429);
  });

  it("no longer accepts a linked picture URL", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const res = await api(s).patch("/users/me", { avatarUrl: "https://tracker.example/pixel.png" });
    expect(res.status).toBe(422);
  });

  it("keeps the larger body limit to the upload route", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const res = await api(s).patch("/users/me", { bio: "x".repeat(70_000) });
    expect(res.status).toBe(413);
  });

  it("replaces, switches to a built-in avatar and removes, and old URLs stop working", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const first = (await api(s).put("/users/me/avatar", { image: b64(png), contentType: "image/png" })).body.data.avatarUrl as string;
    const webp = await solid(400, 400).webp().toBuffer();
    const second = (await api(s).put("/users/me/avatar", { image: b64(webp), contentType: "image/webp" })).body.data.avatarUrl as string;
    expect(second).not.toBe(first);
    expect((await ctx.http.get(first)).status).toBe(404);
    expect((await ctx.http.get(second)).status).toBe(200);
    expect(await ctx.prisma.userAvatar.count()).toBe(1);

    expect((await api(s).put("/users/me/avatar/preset", { preset: "not-a-preset" })).status).toBe(422);
    const preset = await api(s).put("/users/me/avatar/preset", { preset: "aurora" });
    expect(preset.body.data).toEqual({ avatarUrl: null, avatarPreset: "aurora" });
    expect((await ctx.http.get(second)).status).toBe(404);
    expect(await ctx.prisma.userAvatar.count()).toBe(0);

    expect((await api(s).del("/users/me/avatar")).body.data).toEqual({ avatarUrl: null, avatarPreset: null });
    expect((await api(s).get("/users/me")).body.data.profile).toMatchObject({ avatarUrl: null, avatarPreset: null });
  });

  it("needs a session to change, shows on the payment identity, and stops being served after deactivation", async () => {
    expect((await ctx.http.put("/api/v1/users/me/avatar").send({ image: b64(png), contentType: "image/png" })).status).toBe(401);
    expect((await ctx.http.get("/api/v1/avatars/not-a-uuid")).status).toBe(404);

    const s = await signUp(ctx, "ada@example.com");
    await api(s).put("/users/me/username", { username: "ada" });
    const url = (await api(s).put("/users/me/avatar", { image: b64(png), contentType: "image/png" })).body.data.avatarUrl as string;
    const bob = await signUp(ctx, "bob@example.com");
    expect((await api(bob).get("/payments/resolve/ada")).body.data).toMatchObject({ avatarUrl: url, avatarPreset: null });

    const exported = await api(s).get("/users/me/export");
    expect(exported.body.data.profilePicture).toMatchObject({ contentType: "image/webp", width: 512, height: 512 });
    expect(sniffImage(Buffer.from(exported.body.data.profilePicture.dataBase64, "base64"))).toBe("image/webp");

    expect((await api(s).del("/users/me", { password: PASSWORD, confirm: "DEACTIVATE" })).status).toBe(200);
    expect((await ctx.http.get(url)).status).toBe(404);
  });
});

describe("sniffImage", () => {
  it("recognises only JPEG, PNG and WebP signatures", () => {
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(Buffer.from("GIF89a"))).toBeNull();
    expect(sniffImage(Buffer.from("<svg"))).toBeNull();
    expect(sniffImage(Buffer.from("RIFF\0\0\0\0WAVE"))).toBeNull();
  });
});
