const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

export class ImageError extends Error {}

/**
 * Validates an uploaded photo, center-crops it to a square and downsizes it,
 * returning a compact JPEG data URL (~10–30 KB) that is safe to keep in localStorage.
 * Runs entirely in the browser; the file is never uploaded.
 */
export async function fileToAvatar(file: File, size = 256): Promise<string> {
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
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageError("Your browser can't process images.");
    ctx.fillStyle = "#F5F7F6";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
