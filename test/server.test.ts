import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Board } from "../src/board.js";
import { isLocalHost, startServer, type RunningServer } from "../src/server/server.js";
import { png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const running: RunningServer[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
});

async function serve(withBoard = true) {
  const dir = tempDir();
  const path = join(dir, "s.wallmap");
  if (withBoard) {
    const b = Board.create(path, "Served", "cli");
    b.addImage({ caption: "First" });
    b.close();
  }
  const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_BOARDS: join(dir, "boards") };
  const server = await startServer({ boardPath: withBoard ? path : undefined, port: 0, pollMs: 50, env, uiDir: join(dir, "ui") });
  running.push(server);
  const origin = server.url.replace(/\/$/, "");
  const get = (route: string, headers: Record<string, string> = {}) => fetch(origin + route, { headers });
  const post = (route: string, body: unknown, headers: Record<string, string> = { origin, "x-wallmap-token": server.token }) =>
    fetch(origin + route, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { server, path, origin, get, post, dir };
}

describe("dashboard server", () => {
  it("answers ping and serves the Board as JSON", async () => {
    const { get, path } = await serve();
    const ping = (await (await get("/api/ping")).json()) as { wallmap: boolean; board: string };
    expect(ping.wallmap).toBe(true);
    expect(ping.board).toBe(path);
    const board = (await (await get("/api/board")).json()) as { name: string; images: { caption: string }[]; canUndo: boolean };
    expect(board.name).toBe("Served");
    expect(board.images.map((i) => i.caption)).toEqual(["First"]);
    expect(board.canUndo).toBe(true);
  });

  it("refuses other Host names and writes without the page's Origin and token", async () => {
    const { origin, get, post, server } = await serve();
    expect([isLocalHost("127.0.0.1:27896"), isLocalHost("localhost"), isLocalHost("[::1]:1"), isLocalHost("evil.example"), isLocalHost(undefined)]).toEqual([true, true, true, false, false]);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, {})).status).toBe(403);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, { origin: "http://evil.example", "x-wallmap-token": server.token })).status).toBe(403);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] }, { origin, "x-wallmap-token": "wrong" })).status).toBe(403);
    expect(((await (await get("/api/board")).json()) as { images: unknown[] }).images).toHaveLength(1);
  });

  it("applies ops as one Change by dashboard, with undo and redo", async () => {
    const { get, post, path } = await serve();
    const r = await post("/api/ops", { summary: "Two", ops: [{ op: "add_image", caption: "A", as: "a", x: 0, y: 0 }, { op: "add_image", caption: "B", x: 300, y: 0 }, { op: "link", from: "@a", to: "B" }] });
    expect(r.status).toBe(200);
    const board = closeLater(Board.open(path, "cli"));
    expect(board.history()[0]).toMatchObject({ actor: "dashboard", summary: "Two" });
    expect(board.images()).toHaveLength(3);
    expect((await (await post("/api/undo", {})).json()) as { summary: string }).toEqual({ summary: "Two" });
    expect(((await (await get("/api/board")).json()) as { images: unknown[] }).images).toHaveLength(1);
    expect((await post("/api/redo", {})).status).toBe(200);
    expect(((await (await get("/api/board")).json()) as { images: unknown[]; canRedo: boolean }).images).toHaveLength(3);
    expect((await post("/api/redo", {})).status).toBe(400);
    expect((await post("/api/ops", { ops: [{ op: "caption", image: "ghost", caption: "x" }] })).status).toBe(400);
    expect((await post("/api/ops", { ops: [] })).status).toBe(400);
  });

  it("stores an uploaded picture and serves it back", async () => {
    const { get, server, origin } = await serve();
    const bytes = png(12, 7);
    const up = await fetch(`${origin}/api/upload?caption=Pic&x=5&y=6`, { method: "POST", headers: { origin, "x-wallmap-token": server.token }, body: bytes });
    expect(up.status).toBe(200);
    const board = (await (await get("/api/board")).json()) as { images: { caption: string; pictureId: number | null; x: number; y: number; pw: number; ph: number }[] };
    const pic = board.images.find((i) => i.caption === "Pic")!;
    expect([pic.x, pic.y, pic.pw, pic.ph]).toEqual([5, 6, 12, 7]);
    const img = await get(`/api/picture/${pic.pictureId}`);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(bytes);
    const bad = await fetch(`${origin}/api/upload`, { method: "POST", headers: { origin, "x-wallmap-token": server.token }, body: "not a picture, just text" });
    expect(bad.status).toBe(400);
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
    const other = Board.open(path, "cli");
    other.addImage({ caption: "From the CLI" });
    other.close();
    await read(/event: change/);
    await reader.cancel();
    expect(seen).toMatch(/event: change/);
  });

  it("home mode: no Board open, then make and open Boards", async () => {
    const { get, post, dir } = await serve(false);
    expect((await get("/api/board")).status).toBe(409);
    expect((await post("/api/ops", { ops: [{ op: "add_image", caption: "x" }] })).status).toBe(409);
    const made = (await (await post("/api/home/new", { name: "Fresh" })).json()) as { path: string };
    expect(made.path).toBe(join(dir, "boards", "Fresh.wallmap"));
    expect(((await (await get("/api/board")).json()) as { name: string }).name).toBe("Fresh");
    const home = (await (await get("/api/home")).json()) as { recent: { name: string }[]; folder: string };
    expect(home.recent.map((r) => r.name)).toContain("Fresh");
    expect((await post("/api/home/open", { path: join(dir, "nope.wallmap") })).status).toBe(400);
    expect((await post("/api/home/new", { name: " " })).status).toBe(400);
  });

  it("says plainly when the port is taken", async () => {
    const a = await serve();
    await expect(startServer({ port: a.server.port, env: { WALLMAP_HOME: join(a.dir, "h2") }, uiDir: a.dir })).rejects.toThrow(/already in use/);
  });
});
