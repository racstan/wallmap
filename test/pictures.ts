// Tiny valid pictures made in memory, for tests.
import { deflateSync } from "node:zlib";

function crc32(buf: Uint8Array): number {
  let r = 0xffffffff;
  for (const b of buf) {
    r ^= b;
    for (let k = 0; k < 8; k++) r = r & 1 ? 0xedb88320 ^ (r >>> 1) : r >>> 1;
  }
  return (r ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A real PNG of one colour. */
export function png(w = 8, h = 6, shade = 120): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, shade)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

export function gif(w: number, h: number): Uint8Array {
  const b = Buffer.alloc(20);
  b.write("GIF89a", 0, "ascii");
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  return new Uint8Array(b);
}

export function jpeg(w: number, h: number): Uint8Array {
  // SOI, an APP0 segment, then a baseline start-of-frame
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.alloc(19);
  sof.set([0xff, 0xc0, 0x00, 0x11, 8], 0);
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  sof[9] = 3;
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]));
}

export function webp(kind: "lossy" | "lossless" | "extended", w: number, h: number): Uint8Array {
  const b = Buffer.alloc(40);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(32, 4);
  b.write("WEBP", 8, "ascii");
  if (kind === "lossy") {
    b.write("VP8 ", 12, "ascii");
    b.writeUInt16LE(w, 26);
    b.writeUInt16LE(h, 28);
  } else if (kind === "lossless") {
    b.write("VP8L", 12, "ascii");
    b[20] = 0x2f;
    b.writeUInt32LE((w - 1) | ((h - 1) << 14), 21);
  } else {
    b.write("VP8X", 12, "ascii");
    b.writeUIntLE(w - 1, 24, 3);
    b.writeUIntLE(h - 1, 27, 3);
  }
  return new Uint8Array(b);
}

/** A GIF with `frames` one-pixel frames (more than one makes it animated). */
export function animatedGif(w: number, h: number, frames: number): Uint8Array {
  const head = Buffer.alloc(13);
  head.write("GIF89a", 0, "ascii");
  head.writeUInt16LE(w, 6);
  head.writeUInt16LE(h, 8);
  const frame = Buffer.concat([
    Buffer.from([0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00]), // graphic control extension, then its block terminator
    Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0]), // image descriptor, no local colour table
    Buffer.from([0x02, 0x02, 0x44, 0x01, 0x00]), // LZW minimum code size, one data block, terminator
  ]);
  return new Uint8Array(Buffer.concat([head, ...Array.from({ length: frames }, () => frame), Buffer.from([0x3b])]));
}

/** An extended WebP with the animation flag set. */
export function animatedWebp(w: number, h: number): Uint8Array {
  const b = Buffer.from(webp("extended", w, h));
  b[20] = 0x02;
  return new Uint8Array(b);
}

const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(8 + body.length);
  return Buffer.concat([size, Buffer.from(type, "ascii"), body]);
};

/** A header-only MP4: an audio track (size 0) and then a video track of w x h in its tkhd box. */
export function mp4(w: number, h: number, version: 0 | 1 = 0): Uint8Array {
  const tkhd = (width: number, height: number) => {
    const b = Buffer.alloc(version === 1 ? 96 : 84);
    b[0] = version;
    b.writeUInt32BE(width * 65536, b.length - 8);
    b.writeUInt32BE(height * 65536, b.length - 4);
    return box("tkhd", b);
  };
  const ftyp = box("ftyp", Buffer.from("isom"), Buffer.alloc(4), Buffer.from("isom"));
  return new Uint8Array(Buffer.concat([ftyp, box("moov", box("trak", tkhd(0, 0)), box("trak", tkhd(w, h)))]));
}

const vint = (n: number) => Buffer.from([0x80 | n]);
const el = (id: number[], ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(id), vint(body.length), body]);
};
const uint16 = (id: number, n: number) => el([id], Buffer.from([n >> 8, n & 255]));

/** A header-only WebM: EBML header, then a Segment of unknown size holding Tracks with one video track. */
export function webm(w: number, h: number): Uint8Array {
  const ebml = el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], Buffer.from("webm")));
  const video = el([0xe0], uint16(0xb0, w), uint16(0xba, h));
  const tracks = el([0x16, 0x54, 0xae, 0x6b], el([0xae], el([0xd7], Buffer.from([1])), video));
  const segment = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), tracks]);
  return new Uint8Array(Buffer.concat([ebml, segment]));
}
