import { describe, expect, it } from "vitest";
import { imageInfo, mediaInfo } from "../src/images/info.js";
import { MAX_VIDEO_BYTES, pictureFromBytes, pictureFromUrl } from "../src/images/source.js";
import { animatedGif, animatedWebp, gif, jpeg, mp4, png, webm, webp } from "./pictures.js";

describe("image headers", () => {
  it("reads PNG, JPEG, GIF and WebP sizes without a dependency", () => {
    expect(imageInfo(png(30, 20))).toEqual({ mime: "image/png", width: 30, height: 20, animated: false });
    expect(imageInfo(jpeg(640, 480))).toEqual({ mime: "image/jpeg", width: 640, height: 480, animated: false });
    expect(imageInfo(gif(16, 9))).toEqual({ mime: "image/gif", width: 16, height: 9, animated: false });
    expect(imageInfo(webp("lossy", 100, 50))).toEqual({ mime: "image/webp", width: 100, height: 50, animated: false });
    expect(imageInfo(webp("lossless", 321, 123))).toEqual({ mime: "image/webp", width: 321, height: 123, animated: false });
    expect(imageInfo(webp("extended", 1024, 768))).toEqual({ mime: "image/webp", width: 1024, height: 768, animated: false });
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

  it("tells a still GIF from an animated one, and an animated WebP by its flag", () => {
    expect(imageInfo(animatedGif(4, 3, 1))).toMatchObject({ mime: "image/gif", width: 4, height: 3, animated: false });
    expect(imageInfo(animatedGif(4, 3, 2))).toMatchObject({ animated: true });
    expect(imageInfo(animatedGif(4, 3, 5))).toMatchObject({ animated: true });
    expect(imageInfo(webp("extended", 10, 10))?.animated).toBe(false);
    expect(imageInfo(webp("lossy", 10, 10))?.animated).toBe(false);
    expect(imageInfo(animatedWebp(30, 20))).toMatchObject({ mime: "image/webp", width: 30, height: 20, animated: true });
  });

  it("reads the size of an MP4 (the video track, 16.16 fixed point) and of a WebM", () => {
    expect(mediaInfo(mp4(1280, 720))).toMatchObject({ mime: "video/mp4", width: 1280, height: 720 });
    expect(mediaInfo(mp4(640, 360, 1))).toMatchObject({ mime: "video/mp4", width: 640, height: 360 });
    expect(mediaInfo(webm(854, 480))).toMatchObject({ mime: "video/webm", width: 854, height: 480 });
    expect(imageInfo(mp4(10, 10))).toBeNull(); // imageInfo stays for pictures
  });

  it("accepts a video whose size cannot be read only with a size from the browser, and caps a video's size", () => {
    const noSize = mp4(0, 0);
    expect(mediaInfo(noSize)).toMatchObject({ mime: "video/mp4", width: 0, height: 0 });
    expect(() => pictureFromBytes(noSize)).toThrow(/size of that video/);
    expect(pictureFromBytes(noSize, { width: 320, height: 240 })).toMatchObject({ mime: "video/mp4", width: 320, height: 240 });
    // the browser's size is for videos only
    expect(pictureFromBytes(png(5, 4), { width: 99, height: 99 })).toMatchObject({ width: 5, height: 4 });
    expect(pictureFromBytes(mp4(100, 50), { width: 1, height: 1 })).toMatchObject({ width: 100, height: 50 });
    const big = Buffer.alloc(MAX_VIDEO_BYTES + 1);
    big.set(mp4(100, 50));
    expect(() => pictureFromBytes(new Uint8Array(big))).toThrow(/video is larger than 200 MB/);
    const ok = Buffer.alloc(30 * 1024 * 1024);
    ok.set(mp4(100, 50));
    expect(pictureFromBytes(new Uint8Array(ok)).width).toBe(100); // a video may pass the 25 MB picture cap
  });

  it("downloads an MP4 within the video cap", async () => {
    const bytes = mp4(64, 48);
    const ok = (async () => new Response(bytes, { headers: { "content-type": "video/mp4" } })) as unknown as typeof fetch;
    expect((await pictureFromUrl("https://example.test/a.mp4", ok)).height).toBe(48);
    const big = (async () => new Response(bytes, { headers: { "content-type": "video/mp4", "content-length": String(300 * 1024 * 1024) } })) as unknown as typeof fetch;
    await expect(pictureFromUrl("https://example.test/big.mp4", big)).rejects.toThrow(/larger than 200 MB/);
  });
});
