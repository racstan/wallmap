import { describe, expect, it } from "vitest";
import { imageInfo } from "../src/images/info.js";
import { pictureFromBytes, pictureFromUrl } from "../src/images/source.js";
import { gif, jpeg, png, webp } from "./pictures.js";

describe("image headers", () => {
  it("reads PNG, JPEG, GIF and WebP sizes without a dependency", () => {
    expect(imageInfo(png(30, 20))).toEqual({ mime: "image/png", width: 30, height: 20 });
    expect(imageInfo(jpeg(640, 480))).toEqual({ mime: "image/jpeg", width: 640, height: 480 });
    expect(imageInfo(gif(16, 9))).toEqual({ mime: "image/gif", width: 16, height: 9 });
    expect(imageInfo(webp("lossy", 100, 50))).toEqual({ mime: "image/webp", width: 100, height: 50 });
    expect(imageInfo(webp("lossless", 321, 123))).toEqual({ mime: "image/webp", width: 321, height: 123 });
    expect(imageInfo(webp("extended", 1024, 768))).toEqual({ mime: "image/webp", width: 1024, height: 768 });
  });

  it("refuses what is not a picture", () => {
    expect(imageInfo(new TextEncoder().encode("this is just some text, not a picture"))).toBeNull();
    expect(imageInfo(new Uint8Array(4))).toBeNull();
    expect(() => pictureFromBytes(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toThrow(/not a PNG/);
  });

  it("downloads only http(s) pictures of an image type", async () => {
    const bytes = png(5, 5);
    const ok = (async () => new Response(bytes, { headers: { "content-type": "image/png" } })) as unknown as typeof fetch;
    expect((await pictureFromUrl("https://example.test/a.png", ok)).width).toBe(5);
    await expect(pictureFromUrl("file:///etc/passwd", ok)).rejects.toThrow(/http and https/);
    await expect(pictureFromUrl("ftp://example.test/a.png", ok)).rejects.toThrow(/http and https/);
    const html = (async () => new Response("<html>", { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    await expect(pictureFromUrl("https://example.test/", html)).rejects.toThrow(/not a picture/);
    const fake = (async () => new Response("not an image at all, sorry", { headers: { "content-type": "image/png" } })) as unknown as typeof fetch;
    await expect(pictureFromUrl("https://example.test/x.png", fake)).rejects.toThrow(/not a PNG/);
    const big = (async () => new Response(bytes, { headers: { "content-type": "image/png", "content-length": String(99 * 1024 * 1024) } })) as unknown as typeof fetch;
    await expect(pictureFromUrl("https://example.test/big.png", big)).rejects.toThrow(/larger than/);
  });
});
