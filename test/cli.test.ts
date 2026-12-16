import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/commands.js";
import { png } from "./pictures.js";
import { tempDir } from "./tmp.js";

function setup() {
  const dir = tempDir();
  const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: join(dir, "walls") };
  const wallmap = async (...argv: string[]) => {
    let out = "";
    let err = "";
    const code = await runCli(argv, { out: (t) => (out += t), err: (t) => (err += t), env });
    return { code, out, err };
  };
  return { dir, env, wallmap };
}

describe("wallmap CLI", () => {
  it("makes a Wall in the default folder and works on the last one used", async () => {
    const { env, wallmap } = setup();
    expect((await wallmap("new", "demo")).out).toMatch(/Made Wall "demo"/);
    expect(existsSync(join(env.WALLMAP_WALLS, "demo.wallmap"))).toBe(true);
    expect((await wallmap("add", "--text", "Kant")).out).toMatch(/Added Placeholder Image 1 {2}Kant/);
    expect((await wallmap("add", "Hume", "--at", "300,40", "--size", "240x100")).out).toMatch(/at 300,40 size 240x100/);
    expect((await wallmap("list")).out).toMatch(/Kant[\s\S]*Hume/);
    expect((await wallmap("walls")).out).toMatch(/demo\.wallmap/);
  });

  it("adds from a file, a Caption and --wall, and gives a Placeholder a picture later", async () => {
    const { dir, wallmap } = setup();
    const file = join(dir, "kant.png");
    writeFileSync(file, png(40, 20));
    const wall = join(dir, "b.wallmap");
    await wallmap("new", wall);
    expect((await wallmap("add", "--file", file, "--wall", wall)).out).toMatch(/Added Image 1 {2}kant {2}\[picture\] .* size 40x20/);
    await wallmap("add", "--text", "Plato", "--wall", wall);
    await wallmap("add", "--text", "Aristotle", "--wall", wall);
    await wallmap("link", "Plato", "Aristotle", "--label", "teacher of", "--wall", wall);
    const before = JSON.parse((await wallmap("show", "Plato", "--json", "--wall", wall)).out);
    expect((await wallmap("picture", "Plato", "--file", file, "--wall", wall)).out).toMatch(/\[picture\]/);
    const after = JSON.parse((await wallmap("show", "Plato", "--json", "--wall", wall)).out);
    expect([after.image.x, after.image.y, after.image.w, after.image.h]).toEqual([before.image.x, before.image.y, before.image.w, before.image.h]);
    expect(after.links).toHaveLength(1);
  });

  it("caption, move, resize, front, back, remove, link, unlink, undo, redo and history", async () => {
    const { wallmap } = setup();
    await wallmap("new", "t");
    await wallmap("add", "--text", "A", "--at", "0,0");
    await wallmap("add", "--text", "B", "--at", "300,0");
    expect((await wallmap("caption", "A", "Alpha")).out).toMatch(/Alpha/);
    expect((await wallmap("move", "Alpha", "--to", "10,20")).out).toMatch(/at 10,20/);
    expect((await wallmap("move", "Alpha", "--by", "5,5")).out).toMatch(/at 15,25/);
    expect((await wallmap("resize", "Alpha", "--size", "400")).out).toMatch(/size 400x240/);
    expect((await wallmap("color", "Alpha", "green")).code).toBe(0);
    expect((await wallmap("front", "Alpha")).code).toBe(0);
    expect((await wallmap("back", "Alpha")).code).toBe(0);
    expect((await wallmap("link", "Alpha", "B", "--label", "to", "--color", "blue")).out).toMatch(/Added Link 1.*"to"/);
    expect((await wallmap("link", "Alpha", "B", "--label", "onwards")).out).toMatch(/Changed Link 1.*onwards/);
    expect((await wallmap("unlink", "Alpha", "B")).out).toMatch(/Removed Link 1/);
    expect((await wallmap("undo")).out).toMatch(/^Undid: Removed Link/);
    expect((await wallmap("redo")).out).toMatch(/^Redid: Removed Link/);
    expect((await wallmap("remove", "B")).out).toMatch(/Removed 1 Image: B/);
    expect((await wallmap("history", "--limit", "3")).out.trim().split("\n")).toHaveLength(3);
    expect((await wallmap("history")).out).toMatch(/cli: Created Wall "t"/);
  });

  it("arrange lays Images out as one Change", async () => {
    const { wallmap } = setup();
    await wallmap("new", "t");
    await wallmap("add", "--text", "A", "--at", "0,0");
    await wallmap("add", "--text", "B", "--at", "500,300");
    await wallmap("add", "--text", "C", "--at", "40,900");
    expect((await wallmap("arrange", "column", "--gap", "10")).out).toMatch(/Arranged 3 Images as a column/);
    expect((await wallmap("arrange", "row", "A", "B")).out).toMatch(/Arranged 2 Images as a row/);
    expect((await wallmap("arrange", "blob")).code).not.toBe(0);
    expect((await wallmap("undo")).out).toMatch(/^Undid: Arranged 2 Images as a row/);
    expect((await wallmap("undo")).out).toMatch(/^Undid: Arranged 3 Images as a column/);
  });

  it("stacks: create, fan, gather, top, remove, delete", async () => {
    const { wallmap } = setup();
    await wallmap("new", "t");
    for (const c of ["A", "B", "C"]) await wallmap("add", "--text", c);
    expect((await wallmap("stack", "create", "Pile", "A", "B")).out).toMatch(/Made Stack 1 "Pile": 2 Images.*gathered/);
    expect((await wallmap("stack", "add", "Pile", "C")).out).toMatch(/3 Images/);
    expect((await wallmap("stack", "fan", "Pile")).out).toMatch(/fanned out/);
    expect((await wallmap("stack", "gather", "Pile")).out).toMatch(/gathered/);
    expect((await wallmap("stack", "top", "Pile", "A")).code).toBe(0);
    expect((await wallmap("stack", "remove", "C")).code).toBe(0);
    expect((await wallmap("stack", "list")).out).toMatch(/2 Images/);
    expect((await wallmap("stack", "delete", "Pile")).code).toBe(0);
    expect((await wallmap("stack", "list")).out).toMatch(/No Stacks/);
  });

  it("export-canvas and import-canvas", async () => {
    const { dir, wallmap } = setup();
    const file = join(dir, "p.png");
    writeFileSync(file, png(30, 30));
    await wallmap("new", "t");
    await wallmap("add", "--file", file, "--caption", "Pic");
    await wallmap("add", "--text", "Note");
    await wallmap("link", "Pic", "Note", "--label", "see");
    const out = join(dir, "out", "t.canvas");
    expect((await wallmap("export-canvas", out)).out).toMatch(/1 pictures/);
    expect(existsSync(join(dir, "out", "t-pictures"))).toBe(true);
    const r = await wallmap("import-canvas", out, "--as", "copy");
    expect(r.out).toMatch(/2 Images, 1 Links, 0 Stacks/);
    expect((await wallmap("list")).out).toMatch(/Pic[\s\S]*Note/);
  });

  it("explains mistakes instead of crashing", async () => {
    const { wallmap } = setup();
    expect((await wallmap("list")).err).toMatch(/No Wall to work on/);
    await wallmap("new", "t");
    expect((await wallmap("show", "ghost")).err).toMatch(/There is no Image "ghost"/);
    expect((await wallmap("add", "--url", "ftp://x/y.png")).err).toMatch(/http and https/);
    expect((await wallmap("add")).code).toBe(2);
    expect((await wallmap("frobnicate")).err).toMatch(/Unknown command/);
    expect((await wallmap("add", "--nonsense")).code).toBe(2);
    expect((await wallmap("--help")).out).toMatch(/export-canvas/);
    expect((await wallmap("open", "--port", "99999")).err).toMatch(/--port takes a port number/);
  });

  it("still accepts the old names: --board, --this-board and the boards command", async () => {
    const { dir, wallmap } = setup();
    const wall = join(dir, "old.wallmap");
    await wallmap("new", wall);
    expect((await wallmap("add", "--text", "Hume", "--board", wall)).out).toMatch(/Added Placeholder Image 1/);
    expect((await wallmap("list", "--board", wall)).out).toMatch(/Hume/);
    expect((await wallmap("boards")).out).toMatch(/old\.wallmap/);
    expect((await wallmap("settings", "--this-board", "--board", wall)).out).toMatch(/This Wall's settings/);
  });
});
