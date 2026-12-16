// Where a picture's bytes come from: a file, raw bytes, or a URL (downloaded once; the copy is stored).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isVideoMime, mediaInfo, type ImageInfo } from "./info.js";

export const MAX_PICTURE_BYTES = 25 * 1024 * 1024;
/** The most one video (MP4, WebM) a Wall accepts. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

const mb = (n: number) => `${n / 1024 / 1024} MB`;
/** The cap for a download or upload of this content type: the video cap for video/*, else the picture cap. */
export const maxBytesFor = (contentType: string): number => (contentType.toLowerCase().startsWith("video/") ? MAX_VIDEO_BYTES : MAX_PICTURE_BYTES);

export class PictureError extends Error {}

export interface Picture extends ImageInfo {
  bytes: Uint8Array;
}

/** `size` is what the browser reported for a video whose header could not be read; it is used for videos only. */
export function pictureFromBytes(bytes: Uint8Array, size?: { width?: number; height?: number }): Picture {
  const info = mediaInfo(bytes);
  if (!info) {
    if (bytes.length > MAX_PICTURE_BYTES) throw new PictureError(`The picture is larger than ${mb(MAX_PICTURE_BYTES)}.`);
    throw new PictureError("That is not a PNG, JPEG, GIF, WebP, MP4 or WebM file.");
  }
  if (isVideoMime(info.mime)) {
    if (bytes.length > MAX_VIDEO_BYTES) throw new PictureError(`The video is larger than ${mb(MAX_VIDEO_BYTES)}.`);
    let { width, height } = info;
    if (!(width > 0 && height > 0) && size?.width && size.height && size.width >= 1 && size.height >= 1) [width, height] = [Math.round(size.width), Math.round(size.height)];
    if (!(width > 0 && height > 0)) throw new PictureError("Could not read the size of that video.");
    return { ...info, width, height, bytes };
  }
  if (bytes.length > MAX_PICTURE_BYTES) throw new PictureError(`The picture is larger than ${mb(MAX_PICTURE_BYTES)}.`);
  return { ...info, bytes };
}

export function pictureFromFile(path: string): Picture {
  const full = resolve(path);
  let bytes: Buffer;
  try {
    bytes = readFileSync(full);
  } catch {
    throw new PictureError(`Cannot read the picture file ${full}.`);
  }
  return pictureFromBytes(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

/** Downloads a picture or video once. Only http and https, image types and MP4 or WebM video; at most MAX_PICTURE_BYTES (MAX_VIDEO_BYTES for a video). */
export async function pictureFromUrl(url: string, fetcher: typeof fetch = fetch): Promise<Picture> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PictureError(`"${url}" is not a web address.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new PictureError("Only http and https addresses can be downloaded.");
  let res: Response;
  try {
    res = await fetcher(parsed, { signal: AbortSignal.timeout(20000), redirect: "follow" });
  } catch (error) {
    throw new PictureError(`Could not download ${url}: ${(error as Error).message}`);
  }
  if (!res.ok) throw new PictureError(`Could not download ${url}: the server answered ${res.status}.`);
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!type.startsWith("image/") && type !== "video/mp4" && type !== "video/webm") throw new PictureError(`${url} is not a picture or video (it is ${type || "of unknown type"}).`);
  const cap = maxBytesFor(type);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > cap) throw new PictureError(`${url} is larger than ${mb(cap)}.`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body?.getReader();
  if (!reader) throw new PictureError(`${url} sent nothing.`);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel();
      throw new PictureError(`${url} is larger than ${mb(cap)}.`);
    }
    chunks.push(value);
  }
  return pictureFromBytes(new Uint8Array(Buffer.concat(chunks)));
}
