// JSON Canvas 1.0 (jsoncanvas.org) export and import.
// Images become `file` nodes (pictures written to a folder beside the .canvas file) or, for
// Placeholder Images, `text` nodes. Links become edges. Stacks become group nodes around their members.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { MIN_SIDE, Wall, WallError } from "./wall.js";
import { pictureFromFile } from "./images/source.js";
import { parseColour } from "./model/colour.js";

interface CanvasNode {
  id: string;
  type: "text" | "file" | "link" | "group";
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  url?: string;
  label?: string;
  /** Not in the JSON Canvas spec: the Image's Caption (a file node has no text of its own). Other apps ignore it. */
  caption?: string;
  /** Not in the JSON Canvas spec either: the Image's Description. Other apps ignore it. */
  description?: string;
}
interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: string;
  toSide?: string;
  toEnd?: string;
  color?: string;
  label?: string;
}

const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm" };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Writes the Wall as a .canvas file; returns the paths written. */
export function exportCanvas(wall: Wall, outPath: string): { canvas: string; folder: string | null; images: number; pictures: number } {
  const canvas = resolve(/\.canvas$/i.test(outPath) ? outPath : `${outPath}.canvas`);
  mkdirSync(dirname(canvas), { recursive: true });
  const folderName = `${basename(canvas, ".canvas")}-pictures`;
  const folder = join(dirname(canvas), folderName);
  const images = wall.images();
  const nodes: CanvasNode[] = [];
  const byId = new Map(images.map((i) => [i.id, i]));
  for (const s of wall.stacks()) {
    const m = s.members.map((id) => byId.get(id)!).filter(Boolean);
    if (m.length === 0) continue;
    const x = Math.min(...m.map((i) => i.x));
    const y = Math.min(...m.map((i) => i.y));
    nodes.push({ id: `stack-${s.id}`, type: "group", x: Math.round(x - 20), y: Math.round(y - 20), width: Math.round(Math.max(...m.map((i) => i.x + i.w)) - x + 40), height: Math.round(Math.max(...m.map((i) => i.y + i.h)) - y + 40), label: s.name });
  }
  let pictures = 0;
  for (const i of images) {
    const base = { id: `image-${i.id}`, x: Math.round(i.x), y: Math.round(i.y), width: Math.round(i.w), height: Math.round(i.h), ...(i.color ? { color: i.color } : {}), ...(i.description ? { description: i.description } : {}) };
    const pic = i.pictureId !== null ? wall.picture(i.pictureId) : undefined;
    if (pic) {
      mkdirSync(folder, { recursive: true });
      const name = `${i.id}-${slug(i.caption) || "image"}${EXT[pic.mime] ?? ".bin"}`;
      writeFileSync(join(folder, name), pic.bytes);
      pictures++;
      nodes.push({ ...base, type: "file", file: `${folderName}/${name}`, caption: i.caption });
    } else {
      nodes.push({ ...base, type: "text", text: i.caption });
    }
  }
  const edges: CanvasEdge[] = wall.links().map((l) => ({ id: `link-${l.id}`, fromNode: `image-${l.from}`, toNode: `image-${l.to}`, toEnd: "arrow", ...(l.label ? { label: l.label } : {}), ...(l.color ? { color: l.color } : {}) }));
  writeFileSync(canvas, `${JSON.stringify({ nodes, edges }, null, 2)}\n`);
  return { canvas, folder: pictures > 0 ? folder : null, images: images.length, pictures };
}

/** Adds what a .canvas file holds to a Wall, as one Change. Returns counts and what could not be read. */
export function importCanvas(wall: Wall, path: string): { images: number; links: number; stacks: number; notes: string[] } {
  const full = resolve(path);
  if (!existsSync(full)) throw new WallError(`No canvas file at ${full}.`);
  let doc: { nodes?: CanvasNode[]; edges?: CanvasEdge[] };
  try {
    doc = JSON.parse(readFileSync(full, "utf8")) as typeof doc;
  } catch {
    throw new WallError(`${full} is not a JSON Canvas file.`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || (doc.nodes !== undefined && !Array.isArray(doc.nodes)) || (doc.edges !== undefined && !Array.isArray(doc.edges)))
    throw new WallError(`${full} is not a JSON Canvas file.`);
  const nodes = (doc.nodes ?? []).filter((n) => n && typeof n.id === "string" && [n.x, n.y, n.width, n.height].every(Number.isFinite));
  const edges = doc.edges ?? [];
  const notes: string[] = [];
  const ids = new Map<string, number>();
  const colour = (c?: string) => (c && parseColour(c)) || undefined; // the spec's "1".."6" presets are left automatic
  let links = 0;
  let stacks = 0;
  wall.batch(`Imported ${basename(full)}`, () => {
    for (const n of nodes) {
      if (n.type === "group") continue;
      let caption = (n.caption ?? n.text ?? n.label ?? "").trim();
      let picture;
      if (n.type === "file" && typeof n.file === "string") {
        const file = resolve(dirname(full), n.file);
        try {
          picture = pictureFromFile(file);
        } catch {
          notes.push(`"${n.file}" is not a picture Wallmap can read; imported as a Placeholder Image.`);
        }
        if (!caption) caption = basename(n.file, extname(n.file));
      } else if (n.type === "link") caption = caption || n.url || "link";
      if (!picture && !caption) caption = n.id;
      const image = wall.addImage({ caption, description: typeof n.description === "string" ? n.description : undefined, picture, x: n.x, y: n.y, w: Math.max(MIN_SIDE, n.width), h: Math.max(MIN_SIDE, n.height), color: colour(n.color) });
      ids.set(n.id, image.id);
    }
    for (const e of edges) {
      const from = ids.get(e.fromNode);
      const to = ids.get(e.toNode);
      if (from === undefined || to === undefined || from === to) continue;
      try {
        wall.link(from, to, { label: e.label, color: colour(e.color) });
        links++;
      } catch (error) {
        notes.push((error as Error).message);
      }
    }
    // a group becomes a Stack of the Images whose centre lies inside it
    const taken = new Set<number>();
    const used = new Set(wall.stacks().map((s) => s.name.toLowerCase()));
    for (const g of nodes.filter((n) => n.type === "group")) {
      const inside = nodes
        .filter((n) => n.type !== "group" && ids.has(n.id))
        .filter((n) => n.x + n.width / 2 >= g.x && n.x + n.width / 2 <= g.x + g.width && n.y + n.height / 2 >= g.y && n.y + n.height / 2 <= g.y + g.height)
        .map((n) => ids.get(n.id)!)
        .filter((id) => !taken.has(id));
      if (inside.length < 2) {
        notes.push(`Group "${g.label ?? g.id}" holds fewer than two Images; not made a Stack.`);
        continue;
      }
      let name = (g.label ?? "").trim() || `Group ${stacks + 1}`;
      for (let k = 2; used.has(name.toLowerCase()); k++) name = `${(g.label ?? "Group").trim()} ${k}`;
      used.add(name.toLowerCase());
      wall.createStack(name, inside);
      inside.forEach((id) => taken.add(id));
      stacks++;
    }
  });
  return { images: ids.size, links, stacks, notes };
}


