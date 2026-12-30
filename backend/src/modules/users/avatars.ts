import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import sharp, { type Metadata } from "sharp";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";

/** Built-in avatars. The clients draw them (brand gradients and a glyph); the server only stores the key. */
export const AVATAR_PRESETS = ["emerald", "mint", "obsidian", "silver", "aurora", "ocean", "sunrise", "dusk", "forest", "prism", "orbit", "paper"] as const;
export type AvatarPreset = (typeof AVATAR_PRESETS)[number];

/** Upload limits. The apps crop and shrink before sending, so real uploads are far below these. */
export const AVATAR_MAX_BYTES = 1_000_000;
const MAX_INPUT_PIXELS = 25_000_000; // refuse decompression bombs before decoding
const SIZE = 512;

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/** Identifies an image by its first bytes. Only JPEG, PNG and WebP are recognised; anything else (SVG, GIF, HEIC, HTML…) is null. */
export function sniffImage(b: Uint8Array): AvatarType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

const SHARP_FORMAT: Record<AvatarType, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

/** Decodes the base64 body strictly: no data: prefix games, no whitespace tricks, no oversize input. */
export function decodeImage(base64: string): Buffer {
  const clean = base64.replace(/^data:image\/(?:jpeg|png|webp);base64,/, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) throw unprocessable(ErrorCode.VALIDATION_FAILED, "The picture isn't valid base64");
  if ((clean.length / 4) * 3 > AVATAR_MAX_BYTES + 2) throw unprocessable(ErrorCode.VALIDATION_FAILED, "The picture is too large (1 MB at most)");
  return Buffer.from(clean, "base64");
}

/**
 * Checks an uploaded picture and re-encodes it: the declared type must match the file's own
 * signature, it must decode as a single still image within the pixel limit, and the result is a
 * fresh 512×512 WebP. Re-encoding drops EXIF (location, camera) and anything else hidden in the
 * file, so only pixels PAYZEN produced are ever stored or served.
 */
export async function normaliseAvatar(input: Buffer, declared: AvatarType) {
  const refuse = (message: string) => unprocessable(ErrorCode.VALIDATION_FAILED, message);
  if (input.length === 0) throw refuse("The picture is empty");
  if (input.length > AVATAR_MAX_BYTES) throw refuse("The picture is too large (1 MB at most)");
  const sniffed = sniffImage(input);
  if (!sniffed) throw refuse("Use a JPEG, PNG or WebP picture");
  if (sniffed !== declared) throw refuse("The picture's type doesn't match its contents");

  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw refuse("The picture couldn't be read");
  }
  if (meta.format !== SHARP_FORMAT[declared]) throw refuse("The picture's type doesn't match its contents");
  if (!meta.width || !meta.height) throw refuse("The picture couldn't be read");
  if ((meta.pages ?? 1) > 1) throw refuse("Animated pictures aren't supported");
  if (meta.width < 64 || meta.height < 64) throw refuse("The picture is too small (64 × 64 pixels at least)");

  try {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate() // apply the camera orientation before the metadata is dropped
      .resize(SIZE, SIZE, { fit: "cover", position: "attention" })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height, contentType: "image/webp" as const, sha256: createHash("sha256").update(data).digest("hex") };
  } catch {
    throw refuse("The picture couldn't be read");
  }
}

export const avatarPath = (id: string) => `/api/v1/avatars/${id}`;

@Injectable()
export class AvatarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async upload(userId: string, input: { image: string; contentType: AvatarType }, client: ClientInfo) {
    const pic = await normaliseAvatar(decodeImage(input.image), input.contentType);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.userAvatar.deleteMany({ where: { userId } });
      const created = await tx.userAvatar.create({ data: { userId, contentType: pic.contentType, bytes: new Uint8Array(pic.bytes), width: pic.width, height: pic.height, sha256: pic.sha256 } });
      await tx.userProfile.update({ where: { userId }, data: { avatarUrl: avatarPath(created.id), avatarPreset: null } });
      return created;
    });
    await this.audit.record({ actorUserId: userId, action: "user.avatar.upload", targetType: "user", targetId: userId, metadata: { bytes: pic.bytes.length, sha256: pic.sha256 }, client });
    return { avatarUrl: avatarPath(row.id), avatarPreset: null };
  }

  async choosePreset(userId: string, preset: AvatarPreset, client: ClientInfo) {
    await this.prisma.$transaction([
      this.prisma.userAvatar.deleteMany({ where: { userId } }),
      this.prisma.userProfile.update({ where: { userId }, data: { avatarUrl: null, avatarPreset: preset } }),
    ]);
    await this.audit.record({ actorUserId: userId, action: "user.avatar.preset", targetType: "user", targetId: userId, metadata: { preset }, client });
    return { avatarUrl: null, avatarPreset: preset };
  }

  async remove(userId: string, client: ClientInfo) {
    await this.prisma.$transaction([
      this.prisma.userAvatar.deleteMany({ where: { userId } }),
      this.prisma.userProfile.update({ where: { userId }, data: { avatarUrl: null, avatarPreset: null } }),
    ]);
    await this.audit.record({ actorUserId: userId, action: "user.avatar.remove", targetType: "user", targetId: userId, client });
    return { avatarUrl: null, avatarPreset: null };
  }

  /** The stored picture for a public avatar URL. Deactivated accounts' pictures are not served. */
  async get(id: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw notFound("Avatar");
    const row = await this.prisma.userAvatar.findUnique({ where: { id }, include: { user: { select: { deletedAt: true } } } });
    if (!row || row.user.deletedAt) throw notFound("Avatar");
    return row;
  }
}
