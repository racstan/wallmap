import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Board } from "../src/board.js";
import { exportCanvas, importCanvas } from "../src/canvas.js";
import { pictureFromBytes } from "../src/images/source.js";
import { png } from "./pictures.js";
import { closeLater, tempDir } from "./tmp.js";

const make = (dir: string, name: string) => closeLater(Board.create(join(dir, `${name}.wallmap`), name, "cli"));

describe("JSON Canvas", () => {
  it("round-trips Images, Placeholder Images, Links and Stacks", () => {
    const dir = tempDir();
    const a = make(dir, "a");
    a.addImage({ caption: "Photo", picture: pictureFromBytes(png(60, 40)), x: 0, y: 0, w: 120, h: 80 });
    a.addImage({ caption: "Note", x: 400, y: 0, color: "red" });
    a.addImage({ caption: "Left", x: 0, y: 500 });
    a.addImage({ caption: "Right", x: 260, y: 500 });
    a.link("Photo", "Note", { label: "cites", color: "blue" });
    a.createStack("Pair", ["Left", "Right"]);

    const result = exportCanvas(a, join(dir, "export", "a.canvas"));
    expect(result.pictures).toBe(1);
    const doc = JSON.parse(readFileSync(result.canvas, "utf8")) as { nodes: { type: string; id: string; file?: string; text?: string; label?: string }[]; edges: { label?: string; color?: string }[] };
    expect(doc.nodes.filter((n) => n.type === "file")).toHaveLength(1);
    expect(doc.nodes.filter((n) => n.type === "text")).toHaveLength(3);
    expect(doc.nodes.find((n) => n.type === "group")?.label).toBe("Pair");
    expect(doc.nodes.find((n) => n.type === "file")?.file).toMatch(/^a-pictures\//);
    expect(doc.edges).toEqual([expect.objectContaining({ label: "cites", color: "#4B7CB8", fromNode: "image-1", toNode: "image-2" })]);

    const b = make(dir, "b");
    const r = importCanvas(b, result.canvas);
    expect(r).toMatchObject({ images: 4, links: 1, stacks: 1 });
    const photo = b.find("Photo");
    expect(photo.pictureId).not.toBeNull();
    expect([photo.w, photo.h]).toEqual([120, 80]);
    expect(b.find("Note")).toMatchObject({ pictureId: null, color: "#C0504D", x: 400 });
    expect(b.links()[0]).toMatchObject({ label: "cites", color: "#4B7CB8" });
    expect(b.stacks()[0]).toMatchObject({ name: "Pair" });
    expect(b.stacks()[0]!.members).toHaveLength(2);
    expect(b.history()[0]!.summary).toMatch(/Imported a\.canvas/);
    b.undo();
    expect(b.images()).toHaveLength(0);
  });

  it("reads canvases from other apps: text, link and unreadable file nodes", () => {
    const dir = tempDir();
    const file = join(dir, "other.canvas");
    writeFileSync(
      file,
      JSON.stringify({
        nodes: [
          { id: "n1", type: "text", x: 0, y: 0, width: 250, height: 60, text: "Hello", color: "4" },
          { id: "n2", type: "file", x: 300, y: 0, width: 250, height: 60, file: "notes/missing.md" },
          { id: "n3", type: "link", x: 600, y: 0, width: 250, height: 60, url: "https://example.org" },
        ],
        edges: [{ id: "e1", fromNode: "n1", toNode: "n2", label: "x" }, { id: "e2", fromNode: "n1", toNode: "nowhere" }],
      }),
    );
    const b = make(dir, "c");
    const r = importCanvas(b, file);
    expect(r.images).toBe(3);
    expect(r.links).toBe(1);
    expect(r.notes[0]).toMatch(/not a picture/);
    expect(b.find("missing").pictureId).toBeNull();
    expect(b.find("Hello").color).toBeNull();
  });
});
