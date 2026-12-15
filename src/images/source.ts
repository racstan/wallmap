// Where a picture's bytes come from: a file, raw bytes, or a URL (downloaded once; the copy is stored).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { imageInfo, type ImageInfo } from "./info.js";

export const MAX_PICTURE_BYTES = 25 * 1024 * 1024;

export class PictureError extends Error {}

export interface Picture extends ImageInfo {
  bytes: Uint8Array;
}

export function pictureFromBytes(bytes: Uint8Array): Picture {
  if (bytes.length > MAX_PICTURE_BYTES) throw new PictureError(`The picture is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
  const info = imageInfo(bytes);
  if (!info) throw new PictureError("That is not a PNG, JPEG, GIF or WebP picture.");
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

/** Downloads a picture once. Only http and https, image types only, at most MAX_PICTURE_BYTES. */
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
  if (!type.startsWith("image/")) throw new PictureError(`${url} is not a picture (it is ${type || "of unknown type"}).`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_PICTURE_BYTES) throw new PictureError(`${url} is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body?.getReader();
  if (!reader) throw new PictureError(`${url} sent nothing.`);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PICTURE_BYTES) {
      await reader.cancel();
      throw new PictureError(`${url} is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
    }
    chunks.push(value);
  }
  return pictureFromBytes(new Uint8Array(Buffer.concat(chunks)));
}
