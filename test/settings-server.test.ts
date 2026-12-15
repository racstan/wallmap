import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Board } from "../src/board.js";
import { startServer, type RunningServer } from "../src/server/server.js";
import { setPersonal } from "../src/settings/personal.js";
import { png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const running: RunningServer[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
});

async function serve() {
  const dir = tempDir();
  const path = join(dir, "s.wallmap");
  const b = Board.create(path, "Served", "cli");
  b.addImage({ caption: "Socrates" });
  b.addImage({ caption: "Plato" });
  b.addImage({ caption: "Aristotle" });
  b.close();
  const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_BOARDS: join(dir, "boards") };
  const server = await startServer({ boardPath: path, port: 0, pollMs: 50, env, uiDir: join(dir, "ui") });
  running.push(server);
  const origin = server.url.replace(/\/$/, "");
  const ok = { origin, "x-wallmap-token": server.token };
  const get = async <T>(route: string) => (await (await fetch(origin + route)).json()) as T;
  const post = (route: string, body: unknown, headers: Record<string, string> = ok) => fetch(origin + route, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { server, path, origin, get, post, dir, env, ok };
}

describe("settings endpoints", () => {
  it("GET /api/settings gives both kinds with their specs", async () => {
    const { get } = await serve();
    const s = await get<{ personal: { theme: string }; personalSpec: Record<string, unknown>; board: { name: string; drawLinks: boolean }; boardSpec: Record<string, unknown> }>("/api/settings");
    expect(s.personal.theme).toBe("auto");
    expect(Object.keys(s.personalSpec)).toContain("showCaptions");
    expect(s.board).toMatchObject({ name: "Served", drawLinks: true });
    expect(Object.keys(s.boardSpec)).toEqual(["name", "description", "placeholderPalette", "drawLinks"]);
  });

  it("saves personal settings (guarded), checks values, and resets", async () => {
    const { get, post, origin } = await serve();
    expect((await post("/api/settings/personal", { patch: { theme: "dark" } }, {})).status).toBe(403);
    expect((await post("/api/settings/personal", { patch: { theme: "dark", showCaptions: "hover" } })).status).toBe(200);
    expect((await get<{ personal: { theme: string; showCaptions: string } }>("/api/settings")).personal).toMatchObject({ theme: "dark", showCaptions: "hover" });
    const bad = await post("/api/settings/personal", { patch: { theme: "pink" } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toMatch(/one of/);
    expect((await post("/api/settings/personal", {})).status).toBe(400);
    expect((await post("/api/settings/personal", { reset: true })).status).toBe(200);
    expect((await get<{ personal: { theme: string } }>("/api/settings")).personal.theme).toBe("auto");
    void origin;
  });

  it("saves Board settings as one undoable Change by dashboard", async () => {
    const { get, post, path } = await serve();
    expect((await post("/api/settings/board", { patch: { drawLinks: false, name: "Renamed" } }, {})).status).toBe(403);
    expect((await post("/api/settings/board", { patch: { drawLinks: false, name: "Renamed" } })).status).toBe(200);
    const scene = await get<{ name: string; settings: { drawLinks: boolean } }>("/api/board");
    expect([scene.name, scene.settings.drawLinks]).toEqual(["Renamed", false]);
    const board = closeLater(Board.open(path, "cli"));
    expect(board.history()[0]).toMatchObject({ actor: "dashboard" });
    expect((await post("/api/settings/board", { patch: { theme: "dark" } })).status).toBe(400);
    await post("/api/undo", {});
    expect((await get<{ settings: { drawLinks: boolean } }>("/api/board")).settings.drawLinks).toBe(true);
    expect((await post("/api/settings/board", { reset: true })).status).toBe(200);
  });

  it("tells open pages when the personal file changes, even from the CLI", async () => {
    const { origin, env } = await serve();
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
    setPersonal({ theme: "light" }, env);
    await read(/event: settings/);
    await reader.cancel();
    expect(seen).toMatch(/event: settings/);
  });
});

describe("search, pictures and home", () => {
  it("finds Images by Caption, best match first", async () => {
    const { get } = await serve();
    const r = await get<{ images: { caption: string; x: number }[] }>("/api/search?q=ar");
    expect(r.images.map((i) => i.caption)).toEqual(["Aristotle"]);
    expect((await get<{ images: { caption: string }[] }>("/api/search?q=SO")).images.map((i) => i.caption)).toEqual(["Socrates"]);
    expect((await get<{ images: unknown[] }>("/api/search?q=")).images).toEqual([]);
    expect((await get<{ images: { caption: string }[] }>("/api/search?q=t")).images.map((i) => i.caption)).toEqual(["Aristotle", "Plato", "Socrates"]);
  });

  it("gives an existing Image a picture, keeping its place", async () => {
    const { get, origin, ok } = await serve();
    const before = (await get<{ images: { id: number; caption: string; x: number; w: number }[] }>("/api/board")).images.find((i) => i.caption === "Plato")!;
    const up = await fetch(`${origin}/api/upload?image=${before.id}`, { method: "POST", headers: ok, body: png(30, 10) });
    expect(up.status).toBe(200);
    const after = (await get<{ images: { id: number; pictureId: number | null; x: number; w: number }[] }>("/api/board")).images.find((i) => i.id === before.id)!;
    expect(after.pictureId).not.toBeNull();
    expect([after.x, after.w]).toEqual([before.x, before.w]);
    expect((await fetch(`${origin}/api/upload?image=999`, { method: "POST", headers: ok, body: png(3, 3) })).status).toBe(400);
  });

  it("home lists recent Boards with a Missing flag, the folder's files, and imports JSON Canvas", async () => {
    const { get, post, origin, ok, dir, path } = await serve();
    const other = join(dir, "gone.wallmap");
    Board.create(other, "Gone", "cli").close();
    await post("/api/home/open", { path: other });
    await post("/api/home/open", { path });
    rmSync(other, { force: true });
    const home = await get<{ recent: { path: string; exists: boolean; open: boolean }[]; folder: string; defaultFolder: string; files: unknown[]; currentName: string }>("/api/home");
    expect(home.recent.find((r) => r.path === other)).toMatchObject({ exists: false, open: false });
    expect(home.recent.find((r) => r.path === path)).toMatchObject({ exists: true, open: true });
    expect(home.currentName).toBe("Served");
    expect(home.folder).toBe(home.defaultFolder);

    const canvas = JSON.stringify({ nodes: [{ id: "a", type: "text", text: "Alpha", x: 0, y: 0, width: 200, height: 100 }, { id: "b", type: "text", text: "Beta", x: 300, y: 0, width: 200, height: 100 }], edges: [{ id: "e", fromNode: "a", toNode: "b", label: "then" }] });
    const bad = await fetch(`${origin}/api/home/import`, { method: "POST", headers: { ...ok, "x-wallmap-filename": "x.canvas" }, body: "not json" });
    expect(bad.status).toBe(400);
    const imp = await fetch(`${origin}/api/home/import`, { method: "POST", headers: { ...ok, "x-wallmap-filename": "My%20Ideas.canvas" }, body: canvas });
    expect(imp.status).toBe(200);
    const r = (await imp.json()) as { name: string; path: string; report: string };
    expect(r.name).toBe("My Ideas");
    expect(r.report).toMatch(/2 Images, 1 Links/);
    const again = (await (await fetch(`${origin}/api/home/import`, { method: "POST", headers: { ...ok, "x-wallmap-filename": "My%20Ideas.canvas" }, body: canvas })).json()) as { name: string };
    expect(again.name).toBe("My Ideas 2");
    expect((await post("/api/home/open", { path: r.path })).status).toBe(200);
    expect((await get<{ links: { label: string }[] }>("/api/board")).links.map((l) => l.label)).toEqual(["then"]);
  });
});
