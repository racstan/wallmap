import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Wall, WallError } from "../src/wall.js";
import { pictureFromBytes } from "../src/images/source.js";
import { png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const fresh = (actor: "cli" | "mcp" | "dashboard" = "cli") => closeLater(Wall.create(join(tempDir(), "t.wallmap"), "Test", actor));
const pic = (w = 8, h = 6, shade = 120) => pictureFromBytes(png(w, h, shade));

describe("Wall", () => {
  it("adds Placeholder Images and picture Images, and finds them by id or Caption", () => {
    const b = fresh();
    const kant = b.addImage({ caption: "Kant" });
    const p = b.addImage({ caption: "Hume", picture: pic(100, 50), x: 10, y: 20 });
    expect(kant.pictureId).toBeNull();
    expect([kant.w, kant.h]).toEqual([200, 120]);
    expect(p.pictureId).not.toBeNull();
    expect([p.x, p.y, p.w, p.h]).toEqual([10, 20, 100, 50]);
    expect(b.find("kant").id).toBe(kant.id);
    expect(b.find(`I${p.id}`).caption).toBe("Hume");
    expect(() => b.find("nobody")).toThrow(WallError);
    expect(() => b.addImage({})).toThrow(/picture or a Caption/);
    b.addImage({ caption: "Kant" });
    expect(() => b.find("Kant")).toThrow(/More than one/);
  });

  it("stores identical pictures once", () => {
    const b = fresh();
    const a = b.addImage({ caption: "a", picture: pic() });
    const c = b.addImage({ caption: "b", picture: pic() });
    b.addImage({ caption: "c", picture: pic(8, 6, 200) });
    expect(a.pictureId).toBe(c.pictureId);
    expect(b.file.one<{ n: number }>("SELECT COUNT(*) AS n FROM pictures")!.n).toBe(2);
  });

  it("moves, resizes, recolours and reorders, and undoes and redoes each", () => {
    const b = fresh();
    const a = b.addImage({ caption: "A", x: 0, y: 0 });
    const c = b.addImage({ caption: "C", x: 300, y: 0 });
    b.move([a.id], { x: 50, y: 60 });
    expect([b.image(a.id).x, b.image(a.id).y]).toEqual([50, 60]);
    b.move([a.id], { dx: 5, dy: -10 });
    expect([b.image(a.id).x, b.image(a.id).y]).toEqual([55, 50]);
    b.resize(a.id, { w: 400 });
    expect([b.image(a.id).w, b.image(a.id).h]).toEqual([400, 240]);
    b.setColour(a.id, "blue");
    expect(b.image(a.id).color).toBe("#4B7CB8");
    b.order([a.id], "front");
    expect(b.image(a.id).z).toBeGreaterThan(b.image(c.id).z);
    b.order([a.id], "back");
    expect(b.image(a.id).z).toBeLessThan(b.image(c.id).z);
    expect(() => b.resize(a.id, { w: 2 })).toThrow(/at least/);
    expect(() => b.setColour(a.id, "plaid")).toThrow(/not a colour/);

    const before = JSON.stringify(b.images());
    b.undo();
    expect(b.image(a.id).z).toBeGreaterThan(b.image(c.id).z);
    b.undo();
    b.undo();
    b.undo();
    b.undo();
    expect([b.image(a.id).x, b.image(a.id).y]).toEqual([50, 60]);
    b.undo();
    expect([b.image(a.id).x, b.image(a.id).y]).toEqual([0, 0]);
    for (let n = 0; n < 6; n++) b.redo();
    expect(JSON.stringify(b.images())).toBe(before);
    expect(() => b.redo()).toThrow(/Nothing to redo/);
  });

  it("a new Change makes undone ones impossible to redo", () => {
    const b = fresh();
    const a = b.addImage({ caption: "A" });
    b.setCaption(a.id, "B");
    b.undo();
    b.setCaption(a.id, "C");
    expect(() => b.redo()).toThrow(/Nothing to redo/);
    b.undo();
    expect(b.image(a.id).caption).toBe("A");
  });

  it("the Wall's creation cannot be undone, and each Change records who made it", () => {
    const b = fresh("mcp");
    expect(() => b.undo()).toThrow(/Nothing to undo/);
    b.addImage({ caption: "x" });
    expect(b.history()[0]).toMatchObject({ actor: "mcp" });
    expect(b.history().map((c) => c.actor)).toEqual(["mcp", "mcp"]);
  });

  it("links, relabels and unlinks Images, and undoes them", () => {
    const b = fresh();
    const s = b.addImage({ caption: "Socrates" });
    const p = b.addImage({ caption: "Plato" });
    const l = b.link("Socrates", "Plato", { label: "teacher of", color: "red" });
    expect(l).toMatchObject({ from: s.id, to: p.id, label: "teacher of", color: "#C0504D" });
    expect(() => b.link("Socrates", "Plato")).toThrow(/already a Link/);
    expect(() => b.link("Plato", "Plato")).toThrow(/two different/);
    b.updateLink(l.id, { label: "mentor of" });
    expect(b.links()[0]!.label).toBe("mentor of");
    b.unlink("Socrates", "Plato");
    expect(b.links()).toHaveLength(0);
    b.undo();
    expect(b.links()[0]!.label).toBe("mentor of");
    b.undo();
    expect(b.links()[0]!.label).toBe("teacher of");
    b.undo();
    expect(b.links()).toHaveLength(0);
  });

  it("removing an Image removes its Links, and undo brings both back", () => {
    const b = fresh();
    b.addImage({ caption: "A" });
    b.addImage({ caption: "B" });
    b.link("A", "B");
    b.remove(["A"]);
    expect(b.images()).toHaveLength(1);
    expect(b.links()).toHaveLength(0);
    b.undo();
    expect(b.images()).toHaveLength(2);
    expect(b.links()).toHaveLength(1);
  });

  it("a Placeholder Image given a picture keeps its place, size, Stack and Links", () => {
    const b = fresh();
    const a = b.addImage({ caption: "Kant", x: 40, y: 50, w: 300, h: 100 });
    b.addImage({ caption: "Hume" });
    b.addImage({ caption: "Locke" });
    b.link("Kant", "Hume", { label: "read" });
    b.createStack("Thinkers", ["Kant", "Locke"]);
    const after = b.setPicture("Kant", pic(50, 50));
    expect(after.pictureId).not.toBeNull();
    expect([after.id, after.x, after.y, after.w, after.h, after.stackId]).toEqual([a.id, 40, 50, 300, 100, b.image(a.id).stackId]);
    expect(b.links()).toHaveLength(1);
    expect(b.stacks()[0]!.members).toContain(a.id);
    b.undo();
    expect(b.image(a.id).pictureId).toBeNull();
    expect(b.links()).toHaveLength(1);
  });

  it("makes Stacks that move as one, fan out, gather and dissolve, with undo", () => {
    const b = fresh();
    const [x, y, z] = ["X", "Y", "Z"].map((c, n) => b.addImage({ caption: c, x: n * 300, y: 0 }));
    const s = b.createStack("Pile", ["X", "Y"]);
    expect(s.members).toEqual([x!.id, y!.id]);
    expect(s.top).toBe(y!.id);
    expect(() => b.createStack("Other", ["X", "Z"])).toThrow(/already in a Stack/);
    expect(() => b.createStack("Pile", ["Z"])).toThrow(/at least two/);
    b.move(["X"], { dx: 10, dy: 10 });
    expect(b.image(y!.id).x).toBe(310);
    expect(b.image(z!.id).x).toBe(600);
    b.gather("Pile");
    expect(b.image(x!.id).x).toBe(b.image(y!.id).x);
    expect(b.stack("Pile").fanned).toBe(false);
    b.fan("Pile");
    expect(b.image(x!.id).x).not.toBe(b.image(y!.id).x);
    expect(b.stack("Pile").fanned).toBe(true);
    b.addToStack("Pile", ["Z"]);
    b.setStackTop("Pile", "Z");
    expect(b.stack("Pile").top).toBe(z!.id);
    b.removeFromStack(["Z"]);
    expect(b.image(z!.id).stackId).toBeNull();
    b.removeFromStack(["X"]); // leaves one: the Stack dissolves
    expect(b.stacks()).toHaveLength(0);
    b.undo();
    expect(b.stacks()).toHaveLength(1);
    expect(b.stacks()[0]!.members).toContain(x!.id);
  });

  it("runs several writes as one Change", () => {
    const b = fresh();
    b.batch("Three Images", () => {
      b.addImage({ caption: "1" });
      b.addImage({ caption: "2" });
      b.addImage({ caption: "3" });
    });
    expect(b.images()).toHaveLength(3);
    expect(b.history()[0]!.summary).toBe("Three Images");
    b.undo();
    expect(b.images()).toHaveLength(0);
    b.redo();
    expect(b.images()).toHaveLength(3);
  });

  it("a batch that fails writes nothing", () => {
    const b = fresh();
    expect(() =>
      b.batch("bad", () => {
        b.addImage({ caption: "ok" });
        b.find("missing");
      }),
    ).toThrow();
    expect(b.images()).toHaveLength(0);
  });

  it("opens again from the file", () => {
    const path = join(tempDir(), "again.wallmap");
    const first = Wall.create(path, "Again", "cli");
    first.addImage({ caption: "kept" });
    first.close();
    const b = closeLater(Wall.open(path, "cli"));
    expect(b.name).toBe("Again");
    expect(b.images()[0]!.caption).toBe("kept");
    expect(() => Wall.create(path, "Again", "cli")).toThrow(/already exists/);
    expect(() => Wall.open(join(tempDir(), "no.wallmap"), "cli")).toThrow(/No Wall/);
  });

  it("arranges Images in a pattern as one Change that one undo takes back", () => {
    const b = fresh();
    const ids = [b.addImage({ caption: "a", x: 0, y: 0 }).id, b.addImage({ caption: "b", x: 900, y: 40 }).id, b.addImage({ caption: "c", x: 100, y: 700 }).id];
    const before = b.images().map((i) => [i.id, i.x, i.y]);
    const n = b.history(50).length;
    b.arrange(ids, "column", 20);
    expect(b.history(50).length).toBe(n + 1);
    expect(b.history(1)[0]!.summary).toBe("Arranged 3 Images as a column");
    const col = b.images();
    expect(col[1]!.y - (col[0]!.y + col[0]!.h)).toBeCloseTo(20);
    b.undo();
    expect(b.images().map((i) => [i.id, i.x, i.y])).toEqual(before);
    b.redo();
    expect(b.images()[1]!.y).toBe(col[1]!.y);
    expect(() => fresh().arrange("all", "grid")).toThrow(/no Images/);
  });

  it("arranges a gathered Stack as one unit and a fanned Stack's Images one by one", () => {
    const b = fresh();
    const a = b.addImage({ caption: "a", x: 0, y: 0 });
    const c = b.addImage({ caption: "c", x: 50, y: 20 });
    const d = b.addImage({ caption: "d", x: 1000, y: 0 });
    b.createStack("S", [a.id, c.id]);
    b.gather("S");
    const gathered = [b.image(a.id), b.image(c.id)].map((i) => [i.x - b.image(a.id).x, i.y - b.image(a.id).y]);
    b.arrange([c.id, d.id], "row", 40); // picking one member takes the whole Stack
    const after = [b.image(a.id), b.image(c.id)].map((i) => [i.x - b.image(a.id).x, i.y - b.image(a.id).y]);
    expect(after).toEqual(gathered);
    expect(b.history(1)[0]!.summary).toBe("Arranged 3 Images as a row");
    b.fan("S");
    b.arrange([a.id, c.id], "column", 10);
    expect(b.image(a.id).x).toBeCloseTo(b.image(c.id).x, 5); // same width, one column
    expect(Math.abs(b.image(a.id).y - b.image(c.id).y)).toBeGreaterThan(100);
  });
});
