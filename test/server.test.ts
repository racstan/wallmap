import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Wall } from "../src/wall.js";
import { isLocalHost, startServer, type RunningServer } from "../src/server/server.js";
import { parseRange } from "../src/server/server.js";
import { animatedGif, mp4, png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const running: RunningServer[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
});

async function serve(withWall = true) {
  const dir = tempDir();
  const path = join(dir, "s.wallmap");
  if (withWall) {
    const b = Wall.create(path, "Served", "cli");
    b.addImage({ caption: "First" });
    b.close();
  }
  const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: join(dir, "walls") };
  const server = await startServer({ wallPath: withWall ? path : undefined, port: 0, pollMs: 50, env, uiDir: join(dir, "ui") });
  running.push(server);
  const origin = server.url.replace(/\/$/, "");
  const get = (route: string, headers: Record<string, string> = {}) => fetch(origin + route, { headers });
  const post = (route: string, body: unknown, headers: Record<string, string> = { origin, "x-wallmap-token": server.token }) =>
    fetch(origin + route, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { server, path, origin, get, post, dir };
}

describe("dashboard server", () => {
  it("answers ping and serves the Wall as JSON", async () => {
    const { get, path } = await serve();
    const ping = (await (await get("/api/ping")).json()) as { wallmap: boolean; wall: string };
    expect(ping.wallmap).toBe(true);
    expect(ping.wall).toBe(path);
    const wall = (await (await get("/api/wall")).json()) as { name: string; images: { caption: string }[]; canUndo: boolean };
    expect(wall.name).toBe("Served");
    expect(wall.images.map((i) => i.caption)).toEqual(["First"]);
    expect(wall.canUndo).toBe(true);
  });

  it("refuses other Host names and writes without the page's Origin and token", async () => {
    const { origin, get, post, server } = await serve();
    expect([isLocalHost("127.0.0.1:27896"), isLocalHost("localhost"), isLocalHost("[::1]:1"), isLocalHost("evil.example"), isLocalHost(undefined)]).toEqual([true, true, true, false, false]);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, {})).status).toBe(403);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, { origin: "http://evil.example", "x-wallmap-token": server.token })).status).toBe(403);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, { origin, "x-wallmap-token": "wrong" })).status).toBe(403);
    expect(((await (await get("/api/wall")).json()) as { images: unknown[] }).images).toHaveLength(1);
  });

  it("applies ops as one Change by dashboard, with undo and redo", async () => {
    const { get, post, path } = await serve();
    const r = await post("/api/ops", { summary: "Two", ops: [{ op: "add_image", caption: "A", as: "a", x: 0, y: 0 }, { op: "add_image", caption: "B", x: 300, y: 0 }, { op: "link", from: "@a", to: "B" }] });
    expect(r.status).toBe(200);
    const wall = closeLater(Wall.open(path, "cli"));
    expect(wall.history()[0]).toMatchObject({ actor: "dashboard", summary: "Two" });
    expect(wall.images()).toHaveLength(3);
    expect((await (await post("/api/undo", {})).json()) as { summary: string }).toEqual({ summary: "Two" });
    expect(((await (await get("/api/wall")).json()) as { images: unknown[] }).images).toHaveLength(1);
    expect((await post("/api/redo", {})).status).toBe(200);
    expect(((await (await get("/api/wall")).json()) as { images: unknown[]; canRedo: boolean }).images).toHaveLength(3);
    expect((await post("/api/redo", {})).status).toBe(400);
    expect((await post("/api/ops", { ops: [{ op: "caption", image: "ghost", caption: "x" }] })).status).toBe(400);
    expect((await post("/api/ops", { ops: [] })).status).toBe(400);
  });

  it("stores an uploaded picture and serves it back", async () => {
    const { get, server, origin } = await serve();
    const bytes = png(12, 7);
    const up = await fetch(`${origin}/api/upload?caption=Pic&x=5&y=6`, { method: "POST", headers: { origin, "x-wallmap-token": server.token }, body: bytes });
    expect(up.status).toBe(200);
    const wall = (await (await get("/api/wall")).json()) as { images: { caption: string; pictureId: number | null; x: number; y: number; pw: number; ph: number }[] };
    const pic = wall.images.find((i) => i.caption === "Pic")!;
    expect([pic.x, pic.y, pic.pw, pic.ph]).toEqual([5, 6, 12, 7]);
    const img = await get(`/api/picture/${pic.pictureId}`);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(bytes);
    const bad = await fetch(`${origin}/api/upload`, { method: "POST", headers: { origin, "x-wallmap-token": server.token }, body: "not a picture, just text" });
    expect(bad.status).toBe(400);
  });

  it("takes a video upload (with the browser size when the header has none) and serves Range requests", async () => {
    const { get, server, origin } = await serve();
    const auth = { origin, "x-wallmap-token": server.token };
    // 3000 bytes: the header, then a pattern we can check slices of
    const video = Buffer.alloc(3000);
    video.set(mp4(320, 180));
    for (let n = 600; n < video.length; n++) video[n] = n % 251;
    const up = await fetch(`${origin}/api/upload?caption=Clip`, { method: "POST", headers: { ...auth, "x-wallmap-media": "video/mp4" }, body: video });
    expect(up.status).toBe(200);
    const noSize = Buffer.alloc(600);
    noSize.set(mp4(0, 0));
    expect((await fetch(`${origin}/api/upload`, { method: "POST", headers: { ...auth, "x-wallmap-media": "video/mp4" }, body: noSize })).status).toBe(400);
    expect((await fetch(`${origin}/api/upload?width=640&height=360&caption=Sized`, { method: "POST", headers: { ...auth, "x-wallmap-media": "video/mp4" }, body: noSize })).status).toBe(200);
    const wall = (await (await get("/api/wall")).json()) as { images: { caption: string; pictureId: number; pw: number; ph: number; moving: string | null }[] };
    const clip = wall.images.find((i) => i.caption === "Clip")!;
    expect([clip.pw, clip.ph, clip.moving]).toEqual([320, 180, "video"]);
    expect(wall.images.find((i) => i.caption === "Sized")).toMatchObject({ pw: 640, ph: 360, moving: "video" });

    const whole = await get(`/api/picture/${clip.pictureId}`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await whole.arrayBuffer()).equals(video)).toBe(true);

    const part = await get(`/api/picture/${clip.pictureId}`, { range: "bytes=1000-1499" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 1000-1499/3000");
    expect(part.headers.get("content-length")).toBe("500");
    expect(Buffer.from(await part.arrayBuffer()).equals(video.subarray(1000, 1500))).toBe(true);
    const open = await get(`/api/picture/${clip.pictureId}`, { range: "bytes=2900-" });
    expect(open.status).toBe(206);
    expect(open.headers.get("content-range")).toBe("bytes 2900-2999/3000");
    expect(Buffer.from(await open.arrayBuffer()).equals(video.subarray(2900))).toBe(true);
    const tail = await get(`/api/picture/${clip.pictureId}`, { range: "bytes=-10" });
    expect(tail.headers.get("content-range")).toBe("bytes 2990-2999/3000");
    expect(Buffer.from(await tail.arrayBuffer()).equals(video.subarray(2990))).toBe(true);
    const clamped = await get(`/api/picture/${clip.pictureId}`, { range: "bytes=2000-9999" });
    expect(clamped.headers.get("content-range")).toBe("bytes 2000-2999/3000");
    await clamped.arrayBuffer();
    const bad = await get(`/api/picture/${clip.pictureId}`, { range: "bytes=5000-6000" });
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe("bytes */3000");
  });

  it("parses Range headers", () => {
    expect(parseRange(undefined, 100)).toBe("none");
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-5", 100)).toEqual({ start: 95, end: 99 });
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=0-9, 20-29", 100)).toEqual({ start: 0, end: 9 });
    for (const bad of ["bytes=100-", "bytes=9-3", "bytes=-0", "bytes=-", "items=0-1", "bytes=a-b"]) expect(parseRange(bad, 100), bad).toBe("bad");
  });

  it("marks an animated GIF as moving, and searches Descriptions", async () => {
    const { get, post, server, origin } = await serve();
    const up = await fetch(`${origin}/api/upload?caption=Spin`, { method: "POST", headers: { origin, "x-wallmap-token": server.token }, body: animatedGif(8, 6, 3) });
    expect(up.status).toBe(200);
    const wall = (await (await get("/api/wall")).json()) as { images: { caption: string; moving: string | null }[] };
    expect(wall.images.find((i) => i.caption === "Spin")!.moving).toBe("animated");
    expect(wall.images.find((i) => i.caption === "First")!.moving).toBeNull();
    expect((await post("/api/ops", { ops: [{ op: "description", image: "First", description: "A quiet harbour at dawn" }] })).status).toBe(200);
    const found = (await (await get("/api/search?q=harbour")).json()) as { images: { caption: string; description: string }[] };
    expect(found.images.map((i) => i.caption)).toEqual(["First"]);
    expect(found.images[0]!.description).toMatch(/harbour/);
    expect(((await (await get("/api/search?q=first")).json()) as { images: unknown[] }).images).toHaveLength(1);
  });

  it("finds Images and Links by ID, and Links by label", async () => {
    const { get, post } = await serve();
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "Plato" }, { op: "add_image", caption: "Socrates" }, { op: "link", from: "Plato", to: "Socrates", label: "taught" }] })).status).toBe(200);
    type Found = { images: { id: number }[]; links: { id: number; label: string }[] };
    const find = async (q: string) => (await (await get(`/api/search?q=${encodeURIComponent(q)}`)).json()) as Found;
    expect((await find("2")).images.map((i) => i.id)).toEqual([2]);
    expect((await find("#1")).images.map((i) => i.id)).toEqual([1]);
    for (const q of ["L1", "link 1", "Link #1"]) expect((await find(q)).links.map((l) => l.id), q).toEqual([1]);
    expect((await find("taught")).links.map((l) => l.label)).toEqual(["taught"]);
    expect((await find("L9")).links).toEqual([]);
  });

  it("tells a page about changes made by another process (live updates)", async () => {
    const { origin, path } = await serve();
    const res = await fetch(`${origin}/api/events`);
    const reader = res.body!.getReader();
    const text = new TextDecoder();
    let seen = "";
    const read = async (until: RegExp) => {
      const end = Date.now() + 5000;
      while (!until.test(seen) && Date.now() < end) {
        const { value, done } = await reader.read();
        if (done) break;
        seen += text.decode(value);
      }
    };
    await read(/event: hello/);
    const other = Wall.open(path, "cli");
    other.addImage({ caption: "From the CLI" });
    other.close();
    await read(/event: change/);
    await reader.cancel();
    expect(seen).toMatch(/event: change/);
  });

  it("home mode: no Wall open, then make and open Walls", async () => {
    const { get, post, dir } = await serve(false);
    expect((await get("/api/wall")).status).toBe(409);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] })).status).toBe(409);
    const made = (await (await post("/api/home/new", { name: "Fresh" })).json()) as { path: string };
    expect(made.path).toBe(join(dir, "walls", "Fresh.wallmap"));
    expect(((await (await get("/api/wall")).json()) as { name: string }).name).toBe("Fresh");
    const home = (await (await get("/api/home")).json()) as { recent: { name: string }[]; folder: string };
    expect(home.recent.map((r) => r.name)).toContain("Fresh");
    expect((await post("/api/home/open", { path: join(dir, "nope.wallmap") })).status).toBe(400);
    expect((await post("/api/home/new", { name: " " })).status).toBe(400);
  });

  it("makes a Wall at a chosen path, refusing a bad name or an existing file", async () => {
    const { get, post, dir } = await serve(false);
    const chosen = join(dir, "elsewhere", "Picked.wallmap");
    const made = (await (await post("/api/home/new", { name: "Picked", path: chosen })).json()) as { path: string };
    expect(made.path).toBe(chosen);
    expect(((await (await get("/api/wall")).json()) as { name: string }).name).toBe("Picked");
    expect((await post("/api/home/new", { name: "Picked", path: chosen })).status).toBe(409);
    expect((await post("/api/home/new", { name: "Bad", path: join(dir, "bad.txt") })).status).toBe(400);
  });

  it("says plainly when the port is taken", async () => {
    const a = await serve();
    await expect(startServer({ port: a.server.port, env: { WALLMAP_HOME: join(a.dir, "h2") }, uiDir: a.dir })).rejects.toThrow(/already in use/);
  });
});
