// Reads an image's type and size from its header bytes (PNG, JPEG, GIF, WebP), with no dependency.
export interface ImageInfo {
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  width: number;
  height: number;
}

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const b = bytes;
  if (b.length < 16) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // PNG: signature, then IHDR with big-endian width and height
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") return ok("image/png", v.getUint32(16), v.getUint32(20));
  // GIF: GIF87a / GIF89a, little-endian width and height
  if (ascii(b, 0, 3) === "GIF") return ok("image/gif", v.getUint16(6, true), v.getUint16(8, true));
  // WebP: RIFF....WEBP, then VP8 (lossy), VP8L (lossless) or VP8X (extended)
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const kind = ascii(b, 12, 4);
    if (kind === "VP8X" && b.length >= 30) return ok("image/webp", 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)));
    if (kind === "VP8 " && b.length >= 30) return ok("image/webp", v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
    if (kind === "VP8L" && b.length >= 25 && b[20] === 0x2f) {
      const bits = v.getUint32(21, true);
      return ok("image/webp", (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    return null;
  }
  // JPEG: FFD8, then segments until a start-of-frame marker
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1]!;
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const length = v.getUint16(i + 2);
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return ok("image/jpeg", v.getUint16(i + 7), v.getUint16(i + 5));
      i += 2 + length;
    }
  }
  return null;
}

function ok(mime: ImageInfo["mime"], width: number, height: number): ImageInfo | null {
  return width > 0 && height > 0 ? { mime, width, height } : null;
}
