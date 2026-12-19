// One vocabulary of writes shared by the MCP server and the dashboard's server: a list of ops, run as
// ONE Change. Pictures (file or url) are fetched first (async), then the writes run together.
import * as z from "zod";
import { PATTERNS } from "./arrange.js";
import { Wall, WallError, type Image } from "./wall.js";
import { pictureFromFile, pictureFromUrl, type Picture } from "./images/source.js";

export const OP_NAMES = [
  "add_image", "caption", "description", "color", "move", "arrange", "resize", "place", "order", "picture", "remove",
  "link", "update_link", "unlink", "stack_create", "stack_add", "stack_remove", "stack_fan", "stack_gather", "stack_delete", "stack_top", "stack_rename",
  "rename_wall", "wall_settings", "wall_settings_reset",
] as const;

const ref = z.union([z.string(), z.number()]);

/** One write. Which fields matter depends on `op`; see docs/architecture/mcp.md. */
export const opShape = {
  op: z.enum(OP_NAMES),
  as: z.string().optional().describe("add_image, stack_create: a name later ops in the same batch can use as @name."),
  image: ref.optional().describe("An Image id or Caption (or @name)."),
  images: z.array(ref).optional().describe("Several Images (move, arrange, order, remove, stack_create, stack_add, stack_remove)."),
  caption: z.string().optional().describe("add_image, caption: the Image's short title."),
  description: z.string().optional().describe("add_image, description: the Image's longer text (empty clears it)."),
  file: z.string().optional().describe("add_image, picture: a picture or video (MP4, WebM) file on this computer."),
  url: z.string().optional().describe("add_image, picture: an http(s) address; the picture is downloaded once and stored."),
  x: z.number().optional(),
  y: z.number().optional(),
  dx: z.number().optional(),
  dy: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  color: z.string().optional().describe("A colour name or #rrggbb."),
  pattern: z.enum(PATTERNS).optional().describe("arrange: grid, rectangle, row, column, circle or triangle."),
  gap: z.number().optional().describe("arrange: space between Images (default 40). `images` empty or absent means the whole Wall."),
  position: z.enum(["front", "back"]).optional().describe("order."),
  from: ref.optional().describe("link, unlink: the Image the arrow leaves."),
  to: ref.optional().describe("link, unlink: the Image the arrow points at."),
  link: z.number().int().optional().describe("update_link: the Link's id."),
  label: z.string().optional(),
  stack: ref.optional().describe("A Stack's name or id."),
  name: z.string().optional().describe("stack_create, stack_rename, rename_wall."),
  settings: z.record(z.string(), z.union([z.string(), z.boolean()])).optional().describe("wall_settings: Wall setting names and values (name, description, placeholderPalette, drawLinks)."),
};
export const opObject = z.object(opShape);
export type Op = z.infer<typeof opObject>;

export interface OpResult {
  text: string;
  /** Ids of Images made or changed, for the caller to show. */
  ids: number[];
}

async function picturesFor(ops: Op[]): Promise<Map<number, Picture>> {
  const out = new Map<number, Picture>();
  for (const [n, op] of ops.entries()) {
    if (op.op !== "add_image" && op.op !== "picture") continue;
    if (op.file !== undefined && op.url !== undefined) throw new WallError(`Op ${n + 1}: give file or url, not both.`);
    if (op.file !== undefined) out.set(n, pictureFromFile(op.file));
    else if (op.url !== undefined) out.set(n, await pictureFromUrl(op.url));
  }
  return out;
}

/** Runs the ops as one Change and returns what happened, one line per op. */
export async function runOps(wall: Wall, ops: Op[], summary?: string): Promise<OpResult> {
  if (ops.length === 0) throw new WallError("No ops given.");
  const pictures = await picturesFor(ops);
  const aliases = new Map<string, number | string>();
  const lines: string[] = [];
  const ids: number[] = [];
  const need = <T>(v: T | undefined, what: string, n: number, op: string): T => {
    if (v === undefined) throw new WallError(`Op ${n + 1} (${op}) needs ${what}.`);
    return v;
  };
  const r = (v: string | number, n: number): string | number => {
    if (typeof v === "string" && v.startsWith("@")) {
      const hit = aliases.get(v.slice(1));
      if (hit === undefined) throw new WallError(`Op ${n + 1}: nothing is called ${v} yet.`);
      return hit;
    }
    return v;
  };
  const many = (op: Op, n: number): (string | number)[] => {
    const list = op.images ?? (op.image !== undefined ? [op.image] : undefined);
    return need(list, "images", n, op.op).map((v) => r(v, n));
  };
  const note = (i: Image) => ids.push(i.id);

  const body = () => {
    ops.forEach((op, n) => {
      switch (op.op) {
        case "add_image": {
          const i = wall.addImage({ caption: op.caption, description: op.description, picture: pictures.get(n), x: op.x, y: op.y, w: op.width, h: op.height, color: op.color });
          if (op.as) aliases.set(op.as, i.id);
          note(i);
          lines.push(`Added ${i.pictureId === null ? "Placeholder Image" : "Image"} ${wall.describe(i)}`);
          break;
        }
        case "caption": {
          const i = wall.setCaption(r(need(op.image, "image", n, op.op), n), need(op.caption, "caption", n, op.op));
          note(i);
          lines.push(`Caption of ${i.id} is now "${i.caption}"`);
          break;
        }
        case "description": {
          const i = wall.setDescription(r(need(op.image, "image", n, op.op), n), need(op.description, "description", n, op.op));
          note(i);
          lines.push(i.description ? `Description of ${i.id} is now ${i.description.length} characters` : `Description of ${i.id} cleared`);
          break;
        }
        case "color": {
          const i = wall.setColour(r(need(op.image, "image", n, op.op), n), need(op.color, 'color (a colour, or "auto")', n, op.op));
          note(i);
          lines.push(`Colour of ${i.id}: ${i.color ?? "automatic"}`);
          break;
        }
        case "move": {
          const who = many(op, n);
          const moved = op.dx !== undefined || op.dy !== undefined ? wall.move(who, { dx: op.dx ?? 0, dy: op.dy ?? 0 }) : wall.move(who, { x: need(op.x, "x and y (or dx and dy)", n, op.op), y: need(op.y, "x and y", n, op.op) });
          moved.forEach(note);
          lines.push(`Moved ${moved.map((i) => i.id).join(", ")}`);
          break;
        }
        case "arrange": {
          const who = (op.images ?? (op.image !== undefined ? [op.image] : [])).map((v) => r(v, n));
          const moved = wall.arrange(who.length ? who : "all", need(op.pattern, `pattern (${PATTERNS.join(", ")})`, n, op.op), op.gap);
          moved.forEach(note);
          lines.push(`Arranged ${moved.length} Image${moved.length === 1 ? "" : "s"} as a ${op.pattern}`);
          break;
        }
        case "resize": {
          const i = wall.resize(r(need(op.image, "image", n, op.op), n), { w: op.width, h: op.height });
          note(i);
          lines.push(`Resized ${i.id} to ${Math.round(i.w)}x${Math.round(i.h)}`);
          break;
        }
        case "place": {
          const i = wall.place(r(need(op.image, "image", n, op.op), n), { x: need(op.x, "x", n, op.op), y: need(op.y, "y", n, op.op), w: need(op.width, "width", n, op.op), h: need(op.height, "height", n, op.op) });
          note(i);
          lines.push(`Placed ${i.id}`);
          break;
        }
        case "order": {
          const moved = wall.order(many(op, n), need(op.position, "position (front or back)", n, op.op));
          moved.forEach(note);
          lines.push(`Sent ${moved.map((i) => i.id).join(", ")} to the ${op.position}`);
          break;
        }
        case "picture": {
          const p = need(pictures.get(n), "file or url", n, op.op);
          const i = wall.setPicture(r(need(op.image, "image", n, op.op), n), p);
          note(i);
          lines.push(`Gave ${i.id} a picture`);
          break;
        }
        case "remove": {
          const gone = wall.remove(many(op, n));
          lines.push(`Removed ${gone.map((i) => i.id).join(", ")}`);
          break;
        }
        case "link": {
          const l = wall.link(r(need(op.from, "from", n, op.op), n), r(need(op.to, "to", n, op.op), n), { label: op.label, color: op.color });
          lines.push(`Linked ${l.from} -> ${l.to}${l.label ? ` "${l.label}"` : ""} (Link ${l.id})`);
          break;
        }
        case "update_link": {
          const id = op.link ?? wall.linkBetween(r(need(op.from, "link or from and to", n, op.op), n), r(need(op.to, "to", n, op.op), n)).id;
          const l = wall.updateLink(id, { label: op.label, color: op.color });
          lines.push(`Link ${l.id} now ${l.label ? `"${l.label}"` : "unlabelled"}`);
          break;
        }
        case "unlink": {
          const l = wall.unlink(r(need(op.from, "from", n, op.op), n), r(need(op.to, "to", n, op.op), n));
          lines.push(`Removed Link ${l.id}`);
          break;
        }
        case "stack_create": {
          const s = wall.createStack(need(op.name, "name", n, op.op), many(op, n));
          if (op.as) aliases.set(op.as, s.id);
          lines.push(`Made Stack ${s.id} "${s.name}" of ${s.members.join(", ")}`);
          break;
        }
        case "stack_add": {
          const s = wall.addToStack(r(need(op.stack, "stack", n, op.op), n), many(op, n));
          lines.push(`Stack "${s.name}" now has ${s.members.length} Images`);
          break;
        }
        case "stack_remove":
          wall.removeFromStack(many(op, n));
          lines.push("Took the Images out of their Stacks");
          break;
        case "stack_fan":
          lines.push(`Fanned out Stack "${wall.fan(r(need(op.stack, "stack", n, op.op), n)).name}"`);
          break;
        case "stack_gather":
          lines.push(`Gathered Stack "${wall.gather(r(need(op.stack, "stack", n, op.op), n)).name}"`);
          break;
        case "stack_delete":
          wall.deleteStack(r(need(op.stack, "stack", n, op.op), n));
          lines.push("Dissolved the Stack");
          break;
        case "stack_top": {
          const s = wall.setStackTop(r(need(op.stack, "stack", n, op.op), n), r(need(op.image, "image", n, op.op), n));
          lines.push(`Stack "${s.name}" shows ${s.top} on top`);
          break;
        }
        case "stack_rename": {
          const s = wall.renameStack(r(need(op.stack, "stack", n, op.op), n), need(op.name, "name", n, op.op));
          lines.push(`Stack is now called "${s.name}"`);
          break;
        }
        case "rename_wall":
          wall.rename(need(op.name, "name", n, op.op));
          lines.push(`Wall is now called "${op.name}"`);
          break;
        case "wall_settings": {
          const s = wall.setSettings(need(op.settings, "settings", n, op.op));
          lines.push(`Wall settings: ${Object.entries(s).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ")}`);
          break;
        }
        case "wall_settings_reset":
          wall.resetSettings();
          lines.push("Wall settings are back to the defaults");
          break;
      }
    });
  };
  if (ops.length === 1) body();
  else wall.batch(summary ?? `${ops.length} changes`, body);
  return { text: lines.join("\n"), ids: [...new Set(ids)] };
}
