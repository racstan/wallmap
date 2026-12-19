// Regressions found in the release audit (2026-12-19).
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/commands.js";
import { importCanvas } from "../src/canvas.js";
import { runOps } from "../src/ops.js";
import { Wall, WallError } from "../src/wall.js";
import { closeLater, tempDir } from "./tmp.js";

const newWall = () => closeLater(Wall.create(join(tempDir(), "w.wallmap"), "w", "cli"));

describe("release audit fixes", () => {
  it("the built, minified CLI says 'Nothing to undo.' instead of crashing", () => {
    const cli = resolve("dist/cli.js");
    if (!existsSync(cli)) return; // only after npm run build
    const dir = tempDir();
    const env = { ...process.env, WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: dir, NODE_NO_WARNINGS: "1" };
    execFileSync(process.execPath, [cli, "new", join(dir, "a.wallmap")], { env });
    let err = "";
    try {
      execFileSync(process.execPath, [cli, "undo"], { env, stdio: "pipe" });
    } catch (e) {
      err = String((e as { stderr: Buffer }).stderr);
    }
    expect(err.trim()).toBe("Nothing to undo.");
  });

  it("a Wall still takes Changes after one failed to start because the file was locked", () => {
    const wall = newWall();
    const other = new DatabaseSync(wall.path);
    other.exec("BEGIN IMMEDIATE");
    const slow = Date.now();
    expect(() => wall.addImage({ caption: "A" })).toThrow(/locked/);
    expect(Date.now() - slow).toBeGreaterThan(1000);
    other.exec("ROLLBACK");
    other.close();
    expect(wall.addImage({ caption: "B" }).caption).toBe("B");
  }, 15000);

  it("a batch with arrange in it carries on to the next op, as one Change", async () => {
    const wall = newWall();
    wall.addImage({ caption: "A", x: 0, y: 0 });
    wall.addImage({ caption: "B", x: 500, y: 300 });
    await runOps(wall, [{ op: "arrange", pattern: "column" }, { op: "caption", image: 1, caption: "A2" }], "two");
    expect(wall.image(1).caption).toBe("A2");
    expect(wall.history()[0]!.summary).toBe("two");
  });

  it("arranges Images smaller than the resize minimum", () => {
    const wall = newWall();
    wall.addImage({ caption: "A", x: 0, y: 0, w: 4, h: 4 });
    wall.addImage({ caption: "B", x: 500, y: 0, w: 4, h: 4 });
    expect(wall.arrange("all", "column")).toHaveLength(2);
  });

  it("a Stack of one Image named twice is refused", () => {
    const wall = newWall();
    wall.addImage({ caption: "A" });
    expect(() => wall.createStack("S", [1, 1])).toThrow(/at least two/);
  });

  it("move with no Images, and color with no colour, say what is missing", async () => {
    const wall = newWall();
    wall.addImage({ caption: "A" });
    expect(() => wall.move([], { x: 1, y: 2 })).toThrow(WallError);
    await expect(runOps(wall, [{ op: "color", image: 1 }])).rejects.toThrow(/needs color/);
  });

  it("refuses a canvas file that is not an object with arrays", () => {
    const wall = newWall();
    const file = join(tempDir(), "bad.canvas");
    for (const text of ["null", '"x"', '{"nodes":{}}']) {
      writeFileSync(file, text);
      expect(() => importCanvas(wall, file)).toThrow(/is not a JSON Canvas file/);
    }
  });

  it("import-canvas --as works with no Wall yet, and a failed one leaves nothing behind", async () => {
    const dir = tempDir();
    const env = { WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: join(dir, "walls") };
    const run = (...argv: string[]) => runCli(argv, { out: () => {}, err: () => {}, env });
    const canvas = join(dir, "c.canvas");
    writeFileSync(canvas, JSON.stringify({ nodes: [{ id: "a", type: "text", text: "Hi", x: 0, y: 0, width: 200, height: 100 }], edges: [] }));
    expect(await run("import-canvas", canvas, "--as", "fresh")).toBe(0);
    expect(existsSync(join(dir, "walls", "fresh.wallmap"))).toBe(true);
    expect(await run("import-canvas", join(dir, "missing.canvas"), "--as", "broken")).not.toBe(0);
    expect(existsSync(join(dir, "walls", "broken.wallmap"))).toBe(false);
  });
});
