// Reads a picture's type and size from its header bytes (PNG, JPEG, GIF, WebP, and the videos MP4 and
// WebM), with no dependency. Also says whether a GIF or WebP is animated.
export interface ImageInfo {
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "video/mp4" | "video/webm";
  /** 0 only for a video whose size could not be read from its header. */
  width: number;
  height: number;
  /** A GIF with more than one frame, or a WebP with its animation flag. Videos are not "animated": see isVideo. */
  animated: boolean;
}

export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export const VIDEO_MIMES = ["video/mp4", "video/webm"] as const;

export const isVideoMime = (mime: string): boolean => (VIDEO_MIMES as readonly string[]).includes(mime);

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** Type and size of a picture or video, or null when the bytes are none of those. A video whose size cannot be read has width and height 0. */
export function mediaInfo(bytes: Uint8Array): ImageInfo | null {
  return imageInfo(bytes) ?? videoInfo(bytes);
}

export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const b = bytes;
  if (b.length < 16) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // PNG: signature, then IHDR with big-endian width and height
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && ascii(b, 12, 4) === "IHDR") return ok("image/png", v.getUint32(16), v.getUint32(20));
  // GIF: GIF87a / GIF89a, little-endian width and height
  if (ascii(b, 0, 3) === "GIF") return ok("image/gif", v.getUint16(6, true), v.getUint16(8, true), gifFrames(b) > 1);
  // WebP: RIFF....WEBP, then VP8 (lossy), VP8L (lossless) or VP8X (extended)
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const kind = ascii(b, 12, 4);
    if (kind === "VP8X" && b.length >= 30) return ok("image/webp", 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)), (b[20]! & 0x02) !== 0 || hasChunk(b, "ANIM"));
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

function ok(mime: ImageInfo["mime"], width: number, height: number, animated = false): ImageInfo | null {
  return width > 0 && height > 0 ? { mime, width, height, animated } : null;
}

/** Counts a GIF's image descriptors by walking its blocks; stops at the trailer or at the first thing that does not parse. */
export function gifFrames(b: Uint8Array): number {
  if (b.length < 13) return 0;
  let i = 13;
  if (b[10]! & 0x80) i += 3 * (1 << ((b[10]! & 7) + 1));
  const skipBlocks = () => {
    while (i < b.length && b[i] !== 0) i += b[i]! + 1;
    i++;
  };
  let frames = 0;
  while (i < b.length) {
    const kind = b[i]!;
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      i += 2;
      skipBlocks();
    } else if (kind === 0x2c) {
      if (i + 10 > b.length) break;
      frames++;
      const flags = b[i + 9]!;
      i += 10;
      if (flags & 0x80) i += 3 * (1 << ((flags & 7) + 1));
      i++; // LZW minimum code size
      skipBlocks();
      if (frames > 1) break;
    } else break;
  }
  return frames;
}

/** Whether a WebP's RIFF chunks include one called `name` (ANIM marks an animation). */
function hasChunk(b: Uint8Array, name: string): boolean {
  let i = 12;
  while (i + 8 <= b.length) {
    if (ascii(b, i, 4) === name) return true;
    const size = b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24);
    i += 8 + size + (size & 1);
  }
  return false;
}

// ---- videos

function videoInfo(b: Uint8Array): ImageInfo | null {
  if (b.length < 16) return null;
  if (ascii(b, 4, 4) === "ftyp") {
    const [width, height] = mp4Size(b);
    return { mime: "video/mp4", width, height, animated: false };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    const [width, height] = webmSize(b);
    return { mime: "video/webm", width, height, animated: false };
  }
  return null;
}

/** The size of the first video track of an MP4 (moov > trak > tkhd, 16.16 fixed point), or [0, 0]. */
function mp4Size(b: Uint8Array): [number, number] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  /** The boxes between start and end: [type, payload start, payload end]. */
  const boxes = (start: number, end: number): [string, number, number][] => {
    const out: [string, number, number][] = [];
    let i = start;
    while (i + 8 <= end) {
      let size = v.getUint32(i);
      let head = 8;
      if (size === 1) {
        if (i + 16 > end) break;
        size = Number(v.getBigUint64(i + 8));
        head = 16;
      } else if (size === 0) size = end - i;
      if (size < head || i + size > end) break;
      out.push([ascii(b, i + 4, 4), i + head, i + size]);
      i += size;
    }
    return out;
  };
  for (const [type, from, to] of boxes(0, b.length)) {
    if (type !== "moov") continue;
    for (const [t2, f2, e2] of boxes(from, to)) {
      if (t2 !== "trak") continue;
      for (const [t3, f3, e3] of boxes(f2, e2)) {
        if (t3 !== "tkhd") continue;
        const version = b[f3]!;
        const at = f3 + (version === 1 ? 88 : 76);
        if (at + 8 > e3) continue;
        const w = v.getUint32(at) / 65536;
        const h = v.getUint32(at + 4) / 65536;
        if (w >= 1 && h >= 1) return [Math.round(w), Math.round(h)];
      }
    }
  }
  return [0, 0];
}

const EBML = { segment: 0x18538067, tracks: 0x1654ae6b, entry: 0xae, video: 0xe0, width: 0xb0, height: 0xba, cluster: 0x1f43b675 };

/** The size of the first video track of a WebM (Segment > Tracks > TrackEntry > Video > PixelWidth, PixelHeight), or [0, 0]. */
function webmSize(b: Uint8Array): [number, number] {
  /** Reads one element header at i: its id, payload start and payload end (end of the data when its size is unknown). */
  const head = (i: number, limit: number): { id: number; from: number; to: number } | null => {
    if (i >= limit) return null;
    const first = b[i]!;
    let idLen = 1;
    while (idLen <= 4 && !(first & (0x80 >> (idLen - 1)))) idLen++;
    if (idLen > 4 || i + idLen >= limit) return null;
    let id = 0;
    for (let k = 0; k < idLen; k++) id = id * 256 + b[i + k]!;
    const s0 = b[i + idLen]!;
    let sizeLen = 1;
    while (sizeLen <= 8 && !(s0 & (0x80 >> (sizeLen - 1)))) sizeLen++;
    if (sizeLen > 8 || i + idLen + sizeLen > limit) return null;
    let size = s0 & (0xff >> sizeLen);
    let unknown = size === (0xff >> sizeLen);
    for (let k = 1; k < sizeLen; k++) {
      size = size * 256 + b[i + idLen + k]!;
      if (b[i + idLen + k] !== 0xff) unknown = false;
    }
    const from = i + idLen + sizeLen;
    return { id, from, to: unknown ? limit : Math.min(limit, from + size) };
  };
  const uint = (from: number, to: number) => {
    let n = 0;
    for (let k = from; k < to; k++) n = n * 256 + b[k]!;
    return n;
  };
  const children = (from: number, to: number) => {
    const out: { id: number; from: number; to: number }[] = [];
    for (let i = from; ; ) {
      const e = head(i, to);
      if (!e) break;
      out.push(e);
      i = e.to;
    }
    return out;
  };
  for (const top of children(0, b.length)) {
    if (top.id !== EBML.segment) continue;
    for (const seg of children(top.from, top.to)) {
      if (seg.id === EBML.cluster) break;
      if (seg.id !== EBML.tracks) continue;
      for (const track of children(seg.from, seg.to)) {
        if (track.id !== EBML.entry) continue;
        for (const part of children(track.from, track.to)) {
          if (part.id !== EBML.video) continue;
          let w = 0;
          let h = 0;
          for (const f of children(part.from, part.to)) {
            if (f.id === EBML.width) w = uint(f.from, f.to);
            else if (f.id === EBML.height) h = uint(f.from, f.to);
          }
          if (w > 0 && h > 0) return [w, h];
        }
      }
    }
  }
  return [0, 0];
}
