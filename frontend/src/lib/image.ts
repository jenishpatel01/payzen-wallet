const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

export class ImageError extends Error {}

// ── Cropping ──────────────────────────────────────────────────────────────
// A square viewport over the picture: the picture always covers it, `zoom` (1–4) scales it up,
// and `offset` moves the picture's centre away from the viewport's centre, in viewport pixels.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export type Size = { width: number; height: number };
export type Offset = { x: number; y: number };

/** Scale at which the picture's shorter side exactly fills the viewport. */
export const coverScale = (img: Size, viewport: number) => viewport / Math.min(img.width, img.height);

/** Keeps the picture covering the viewport: it can't be dragged so far that an edge shows. */
export function clampOffset(img: Size, viewport: number, zoom: number, offset: Offset): Offset {
  const scale = coverScale(img, viewport) * zoom;
  const maxX = Math.max(0, (img.width * scale - viewport) / 2);
  const maxY = Math.max(0, (img.height * scale - viewport) / 2);
  const clamp = (v: number, m: number) => Math.min(m, Math.max(-m, v)) || 0;
  return { x: clamp(offset.x, maxX), y: clamp(offset.y, maxY) };
}

/** The square of the original picture, in its own pixels, that the viewport shows. */
export function sourceRect(img: Size, viewport: number, zoom: number, offset: Offset) {
  const scale = coverScale(img, viewport) * zoom;
  const o = clampOffset(img, viewport, zoom, offset);
  const size = viewport / scale;
  const x = img.width / 2 - o.x / scale - size / 2;
  const y = img.height / 2 - o.y / scale - size / 2;
  return { x: Math.max(0, Math.min(img.width - size, x)), y: Math.max(0, Math.min(img.height - size, y)), size };
}

/** Loads a picture file after checking its type and size. The caller revokes `url`. */
export async function loadImage(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  if (!ALLOWED.includes(file.type)) throw new ImageError("Choose a PNG, JPG, WebP or GIF image.");
  if (file.size > MAX_BYTES) throw new ImageError("That image is over 5 MB. Choose a smaller one.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new ImageError("That file couldn't be read as an image."));
      i.src = url;
    });
    return { img, url };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Draws the chosen square at `size` pixels and returns it as a JPEG data URL. */
export function renderCrop(img: HTMLImageElement, rect: { x: number; y: number; size: number }, size = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("Your browser can't process images.");
  ctx.fillStyle = "#F5F7F6";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, rect.x, rect.y, rect.size, rect.size, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.9);
}
