import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { Wall } from "../src/wall.js";
import { createMcpServer } from "../src/mcp/server.js";
import { png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const clients: Client[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close();
});

async function connect(wall?: string) {
  const home = tempDir();
  const env = { WALLMAP_HOME: join(home, "h"), WALLMAP_WALLS: join(home, "walls") };
  const server = createMcpServer({ wall, env });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  clients.push(client);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content[0]!.text, error: r.isError === true };
  };
  return { client, call, env };
}

async function newWall() {
  const c = await connect();
  const path = join(tempDir(), "m.wallmap");
  expect((await c.call("walls", { action: "create", path, name: "M" })).error).toBe(false);
  return { ...c, path };
}

describe("wallmap mcp", () => {
  it("lists a small set of grouped tools and teaches the vocabulary", async () => {
    const { client } = await connect();
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["walls", "images", "links", "stacks", "batch", "settings", "history"]);
    const text = (client.getInstructions() ?? "").toLowerCase();
    for (const word of ["placeholder image", "caption", "link", "stack", "change", "batch"]) expect(text).toContain(word);
  });

  it("changes only this Wall's settings, as Changes by mcp, and refuses personal ones", async () => {
    const { call } = await newWall();
    expect((await call("settings", { action: "get" })).text).toMatch(/drawLinks: true/);
    expect((await call("settings", { action: "set", values: { drawLinks: false, description: "By an AI" } })).error).toBe(false);
    const got = (await call("settings", { action: "get" })).text;
    expect(got).toMatch(/drawLinks: false/);
    expect(got).toMatch(/By an AI/);
    const refused = await call("settings", { action: "set", values: { theme: "dark" } });
    expect(refused.error).toBe(true);
    expect(refused.text).toMatch(/personal setting/);
    const sharing = await call("settings", { action: "set", values: { shareOnNetwork: true } });
    expect(sharing.error).toBe(true);
    expect(sharing.text).toMatch(/personal setting/);
    expect((await call("history", { action: "list" })).text).toMatch(/mcp: Changed Wall settings/);
    await call("history", { action: "undo" });
    expect((await call("settings", { action: "get" })).text).toMatch(/drawLinks: true/);
    expect((await call("settings", { action: "reset" })).error).toBe(false);
  });

  it("refuses writes until a Wall is opened in this connection", async () => {
    const { call } = await connect();
    expect((await call("images", { action: "add", caption: "x" })).error).toBe(true);
    const { path } = await newWall();
    const c = await connect();
    const r = await c.call("images", { action: "add", caption: "x" });
    expect(r.text).toMatch(/No Wall/);
    expect((await c.call("walls", { action: "open", path })).text).toMatch(/Working on "M"/);
    expect((await c.call("images", { action: "add", caption: "x" })).error).toBe(false);
  });

  it("adds, edits, links and stacks Images; every write is a Change by mcp", async () => {
    const { call, path } = await newWall();
    expect((await call("images", { action: "add", caption: "Socrates", x: 0, y: 0 })).text).toMatch(/Added Placeholder Image 1/);
    await call("images", { action: "add", caption: "Plato", x: 300, y: 0 });
    await call("images", { action: "add", caption: "Aristotle", x: 600, y: 0 });
    expect((await call("links", { action: "add", from: "Socrates", to: "Plato", label: "teacher of" })).error).toBe(false);
    expect((await call("links", { action: "list" })).text).toMatch(/1 -> 2 "teacher of"/);
    await call("links", { action: "update", from: "Socrates", to: "Plato", label: "mentor of" });
    expect((await call("images", { action: "move", image: "Plato", dx: 10, dy: 5 })).text).toMatch(/Moved 2/);
    expect((await call("images", { action: "arrange", pattern: "row" })).text).toMatch(/Arranged 3 Images as a row/);
    expect((await call("history", { action: "undo" })).text).toMatch(/Arranged 3 Images as a row/);
    expect((await call("images", { action: "caption", image: "Plato", caption: "Plato of Athens" })).error).toBe(false);
    expect((await call("images", { action: "resize", image: 1, width: 400 })).text).toMatch(/400x240/);
    expect((await call("images", { action: "order", images: [1], position: "front" })).error).toBe(false);
    expect((await call("stacks", { action: "create", name: "Greeks", images: [1, 2] })).text).toMatch(/Made Stack 1/);
    expect((await call("stacks", { action: "fan", stack: "Greeks" })).error).toBe(false);
    expect((await call("stacks", { action: "list" })).text).toMatch(/fanned out/);
    expect((await call("images", { action: "show", image: "Socrates" })).text).toMatch(/Link 1/);
    expect((await call("images", { action: "show", image: "nobody" })).error).toBe(true);
    const wall = closeLater(Wall.open(path, "cli"));
    const actors = wall.history(50).map((c) => c.actor);
    expect(actors.filter((a) => a === "mcp").length).toBe(actors.length);
    expect(wall.links()[0]!.label).toBe("mentor of");
  });

  it("batch: many writes as one Change with names, taken back by one undo; failure writes nothing", async () => {
    const { call, path } = await newWall();
    const file = join(tempDir(), "p.png");
    writeFileSync(file, png(20, 10));
    const r = await call("batch", {
      summary: "Greek thinkers",
      records: [
        { op: "add_image", caption: "Thales", as: "t", x: 0, y: 0 },
        { op: "add_image", caption: "Anaximander", as: "a", x: 300, y: 0, file },
        { op: "link", from: "@t", to: "@a", label: "pupil" },
        { op: "stack_create", name: "Milesians", images: ["@t", "@a"] },
      ],
    });
    expect(r.error).toBe(false);
    expect(r.text.split("\n")).toHaveLength(4);
    const wall = closeLater(Wall.open(path, "cli"));
    expect(wall.images()).toHaveLength(2);
    expect(wall.history()[0]).toMatchObject({ actor: "mcp", summary: "Greek thinkers" });
    expect((await call("batch", { records: [{ op: "add_image", caption: "Ghost" }, { op: "link", from: "@nope", to: 1 }] })).error).toBe(true);
    expect(closeLater(Wall.open(path, "cli")).images()).toHaveLength(2);
    expect((await call("history", { action: "undo" })).text).toMatch(/Undid: Greek thinkers/);
    expect(closeLater(Wall.open(path, "cli")).images()).toHaveLength(0);
    expect((await call("history", { action: "redo" })).text).toMatch(/Redid: Greek thinkers/);
    expect((await call("history", { action: "list" })).text).toMatch(/mcp: Greek thinkers/);
  });

  it("gives a Placeholder Image a picture and keeps its Links", async () => {
    const { call, path } = await newWall();
    const file = join(tempDir(), "p.png");
    writeFileSync(file, png(20, 10));
    await call("images", { action: "add", caption: "A" });
    await call("images", { action: "add", caption: "B" });
    await call("links", { action: "add", from: "A", to: "B" });
    expect((await call("images", { action: "picture", image: "A", file })).error).toBe(false);
    const wall = closeLater(Wall.open(path, "cli"));
    expect(wall.find("A").pictureId).not.toBeNull();
    expect(wall.links()).toHaveLength(1);
  });

  it("a URL that is not http(s) is refused", async () => {
    const { call } = await newWall();
    const r = await call("images", { action: "add", url: "file:///etc/passwd", caption: "x" });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/http and https/);
  });
});
