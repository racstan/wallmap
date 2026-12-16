import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/commands.js";
import { exportCanvas, importCanvas } from "../src/canvas.js";
import { pictureFromBytes } from "../src/images/source.js";
import { createMcpServer } from "../src/mcp/server.js";
import { FORMAT_VERSION } from "../src/store/schema.js";
import { Wall, WallError } from "../src/wall.js";
import { animatedGif, png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const fresh = () => closeLater(Wall.create(join(tempDir(), "d.wallmap"), "D", "cli"));

describe("Description", () => {
  it("is a Change: added, edited, undone and redone", () => {
    const w = fresh();
    const i = w.addImage({ caption: "Kant", description: "  Born in Königsberg.\r\nWrote the Critiques.  " });
    expect(i.description).toBe("Born in Königsberg.\nWrote the Critiques.");
    w.setDescription("Kant", "Philosopher.");
    expect(w.image(i.id).description).toBe("Philosopher.");
    expect(w.history(1)[0]!.summary).toMatch(/Description of "Kant"/);
    w.undo();
    expect(w.image(i.id).description).toBe("Born in Königsberg.\nWrote the Critiques.");
    w.redo();
    expect(w.image(i.id).description).toBe("Philosopher.");
    w.setDescription(i.id, "");
    expect(w.image(i.id).description).toBe("");
    w.undo();
    w.undo();
    w.undo(); // the add itself: the Image is gone, then redo brings it back with its Description
    expect(w.images()).toHaveLength(0);
    w.redo();
    expect(w.image(i.id).description).toBe("Born in Königsberg.\nWrote the Critiques.");
  });

  it("records nothing when the text does not change, and refuses a huge one", () => {
    const w = fresh();
    const i = w.addImage({ caption: "A", description: "same" });
    const n = w.history(50).length;
    w.setDescription(i.id, "same");
    expect(w.history(50)).toHaveLength(n);
    expect(() => w.setDescription(i.id, "x".repeat(20001))).toThrow(WallError);
  });

  it("goes to the dashboard in the scene, and the scene says what moves", () => {
    const w = fresh();
    w.addImage({ caption: "Still", description: "d", picture: pictureFromBytes(png(8, 6)) });
    w.addImage({ caption: "Gif", picture: pictureFromBytes(animatedGif(8, 6, 3)) });
    const scene = w.scene();
    expect(scene.images.map((i) => [i.caption, i.description, i.moving])).toEqual([
      ["Still", "d", null],
      ["Gif", "", "animated"],
    ]);
  });
});

describe("opening a Wall made before Descriptions and animated pictures", () => {
  it("adds the columns, works out which GIFs move, and keeps the history working", () => {
    const path = join(tempDir(), "old.wallmap");
    const db = new DatabaseSync(path);
    db.exec(`
      CREATE TABLE meta (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, value TEXT NOT NULL);
      CREATE TABLE pictures (id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, bytes BLOB NOT NULL);
      CREATE TABLE images (id INTEGER PRIMARY KEY AUTOINCREMENT, caption TEXT NOT NULL DEFAULT '', x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, z INTEGER NOT NULL DEFAULT 0, color TEXT, stack_id INTEGER, picture_id INTEGER);
      CREATE TABLE links (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '', color TEXT);
      CREATE TABLE stacks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, top_id INTEGER, fanned INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE changes (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, ops TEXT NOT NULL, undone_at TEXT, undone_by TEXT, dead INTEGER NOT NULL DEFAULT 0);
      PRAGMA user_version = 1;
    `);
    db.prepare("INSERT INTO meta (key, value) VALUES ('name', 'Old'), ('format', '1')").run();
    db.prepare("INSERT INTO pictures (hash, mime, width, height, bytes) VALUES ('a', 'image/gif', 8, 6, ?), ('b', 'image/gif', 8, 6, ?), ('c', 'image/png', 8, 6, ?)").run(animatedGif(8, 6, 3), animatedGif(8, 6, 1), png());
    db.prepare("INSERT INTO images (caption, x, y, w, h, z, picture_id) VALUES ('Moving', 0, 0, 80, 60, 1, 1), ('Still gif', 100, 0, 80, 60, 2, 2), ('Png', 200, 0, 80, 60, 3, 3)").run();
    db.prepare("INSERT INTO changes (at, actor, summary, ops) VALUES ('2025-01-01T00:00:00Z', 'cli', 'Created Wall', '[]')").run();
    db.close();

    const w = closeLater(Wall.open(path, "cli"));
    expect(w.file.one<{ user_version: number }>("PRAGMA user_version")!.user_version).toBe(FORMAT_VERSION);
    expect(w.file.meta("format")).toBe(String(FORMAT_VERSION));
    expect(w.images().map((i) => i.description)).toEqual(["", "", ""]);
    expect(w.scene().images.map((i) => i.moving)).toEqual(["animated", null, null]);

    w.setDescription("Png", "Now with a Description");
    expect(w.find("Png").description).toBe("Now with a Description");
    w.undo();
    expect(w.find("Png").description).toBe("");
    w.close();
    // opening again does nothing more, and a second open sees the finished migration
    expect(Wall.open(path, "cli").close()).toBeUndefined();
  });

  it("refuses a Wall from a newer format", () => {
    const path = join(tempDir(), "new.wallmap");
    fresh().close();
    const w = Wall.create(path, "N", "cli");
    w.file.db.exec(`PRAGMA user_version = ${FORMAT_VERSION + 1}`);
    w.close();
    expect(() => Wall.open(path, "cli")).toThrow(/newer Wallmap/);
  });
});

describe("--description on the command line", () => {
  async function cli() {
    const dir = tempDir();
    const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: join(dir, "walls") };
    const run = async (...argv: string[]) => {
      let out = "";
      let err = "";
      const code = await runCli(argv, { out: (t) => (out += t), err: (t) => (err += t), env });
      return { code, out, err };
    };
    await run("new", "t");
    return run;
  }

  it("add takes --description; edit changes the Caption and Description as one Change", async () => {
    const run = await cli();
    expect((await run("add", "--text", "Kant", "--description", "Königsberg")).out).toMatch(/Added Placeholder Image 1.*Königsberg/);
    const shown = (await run("show", "Kant")).out;
    expect(shown).toMatch(/Description: Königsberg/);
    expect(JSON.parse((await run("show", "Kant", "--json")).out).image.description).toBe("Königsberg");
    expect((await run("edit", "Kant", "--caption", "Immanuel Kant", "--description", "Critique of Pure Reason")).code).toBe(0);
    expect(JSON.parse((await run("show", "1", "--json")).out).image).toMatchObject({ caption: "Immanuel Kant", description: "Critique of Pure Reason" });
    expect((await run("undo")).out).toMatch(/Edited/);
    expect(JSON.parse((await run("show", "1", "--json")).out).image).toMatchObject({ caption: "Kant", description: "Königsberg" });
    expect((await run("edit", "Kant")).code).toBe(2);
  });
});

describe("description through MCP", () => {
  const clients: Client[] = [];
  afterEach(async () => {
    for (const c of clients.splice(0)) await c.close();
  });

  it("can be set on add, edited, listed and shown", async () => {
    const home = tempDir();
    const env = { WALLMAP_HOME: join(home, "h"), WALLMAP_WALLS: join(home, "walls") };
    const server = createMcpServer({ env });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1" });
    await Promise.all([server.connect(b), client.connect(a)]);
    clients.push(client);
    const call = async (name: string, args: Record<string, unknown>) => ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0]!.text;
    await call("walls", { action: "create", path: join(tempDir(), "m.wallmap"), name: "M" });
    expect(await call("images", { action: "add", caption: "Socrates", description: "Taught Plato." })).toMatch(/Added Placeholder Image 1.*Taught Plato/);
    expect(await call("images", { action: "description", image: "Socrates", description: "Taught Plato, and drank hemlock." })).toMatch(/Description of 1 is now \d+ characters/);
    expect(await call("images", { action: "list" })).toMatch(/Socrates.*drank hemlock/);
    expect(await call("images", { action: "show", image: 1 })).toMatch(/Description: Taught Plato, and drank hemlock\./);
    expect(await call("batch", { records: [{ op: "description", image: 1, description: "" }] })).toMatch(/cleared/);
    expect(await call("images", { action: "description", image: 1 })).toMatch(/needs description/);
    expect((await call("history", { action: "undo" }))).toMatch(/Undid/);
    expect(await call("images", { action: "show", image: 1 })).toMatch(/drank hemlock/);
    expect((client.getInstructions() ?? "")).toMatch(/Description/);
  });
});

describe("JSON Canvas keeps the Description", () => {
  it("writes it as a custom node property and reads it back", () => {
    const dir = tempDir();
    const a = closeLater(Wall.create(join(dir, "a.wallmap"), "a", "cli"));
    a.addImage({ caption: "Photo", description: "Taken in 1999.\nSecond line.", picture: pictureFromBytes(png(60, 40)) });
    a.addImage({ caption: "Note", description: "Longer text" });
    a.addImage({ caption: "Plain" });
    const out = exportCanvas(a, join(dir, "x", "a.canvas"));
    const doc = JSON.parse(readFileSync(out.canvas, "utf8")) as { nodes: { caption?: string; text?: string; description?: string }[] };
    expect(doc.nodes.map((n) => n.description)).toEqual(["Taken in 1999.\nSecond line.", "Longer text", undefined]);
    expect(doc.nodes[1]!.text).toBe("Note"); // the spec's own `text` stays the Caption
    const b = closeLater(Wall.create(join(dir, "b.wallmap"), "b", "cli"));
    importCanvas(b, out.canvas);
    expect(b.images().map((i) => [i.caption, i.description])).toEqual([["Photo", "Taken in 1999.\nSecond line."], ["Note", "Longer text"], ["Plain", ""]]);
    // a canvas from another app has no description
    const other = join(dir, "other.canvas");
    writeFileSync(other, JSON.stringify({ nodes: [{ id: "1", type: "text", text: "Hi", x: 0, y: 0, width: 100, height: 50 }] }));
    const c = closeLater(Wall.create(join(dir, "c.wallmap"), "c", "cli"));
    importCanvas(c, other);
    expect(c.images()[0]!.description).toBe("");
  });
});
