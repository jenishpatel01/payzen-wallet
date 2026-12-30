import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { API_URL } from "@/lib/api/client";

/** The largest centred square of a picture: what is kept when the system editor didn't crop it. */
export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return { originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side };
}

/**
 * Lets the person pick a photo and crop it to a square (the system editor), then shrinks it to a
 * 512 × 512 JPEG and returns it as base64 for PUT /users/me/avatar. Null when they cancel.
 * The server checks it again and re-encodes it without metadata.
 */
export async function pickAvatar(): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false });
  const asset = r.canceled ? null : r.assets[0];
  if (!asset) return null;
  const ctx = ImageManipulator.manipulate(asset.uri).crop(squareCrop(asset.width, asset.height)).resize({ width: 512, height: 512 });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  return out.base64 ?? null;
}

/** Avatar URLs from the API are paths (/api/v1/avatars/:id); requests go to API_URL + path, so the picture does too. */
export function avatarSource(path: string | null, base = API_URL) {
  if (!path || !base || !path.startsWith("/api/v1/avatars/")) return null;
  return `${base}${path}`;
}
