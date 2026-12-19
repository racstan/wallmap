// A Wall: Images, Links and Stacks on an infinite canvas, kept in one .wallmap file. Every write
// is one Change (WallFile.change), so it is recorded with who made it and can be undone and redone.
import { WallFile, WallFileError, type Actor } from "./store/wallFile.js";
import { canRedo, canUndo, HistoryError, listChanges, redo as redoChange, undo as undoChange, type ChangeInfo } from "./history.js";
import { parseColour } from "./model/colour.js";
import type { Picture } from "./images/source.js";
import { arrange as arrangeBoxes, DEFAULT_GAP, type Box, type Pattern } from "./arrange.js";
import { WALL, checkValue, defaults, isPersonalKey, SettingsError, type SettingValue } from "./settings/spec.js";

export class WallError extends Error {}

export interface Image {
  id: number;
  caption: string;
  /** The longer text; the Caption is the short title. */
  description: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  /** The colour the user chose (#rrggbb), or null for the automatic one. */
  color: string | null;
  stackId: number | null;
  /** The stored picture, or null for a Placeholder Image. */
  pictureId: number | null;
}

export interface Link {
  id: number;
  from: number;
  to: number;
  label: string;
  color: string | null;
}

export interface Stack {
  id: number;
  name: string;
  top: number | null;
  fanned: boolean;
  members: number[];
}

export interface PictureInfo {
  id: number;
  mime: string;
  width: number;
  height: number;
  /** A GIF or WebP with more than one frame. */
  animated: boolean;
}

/** What moves in an Image's picture: an animated GIF or WebP, a video, or nothing. */
export type Moving = "animated" | "video" | null;

/** The longest Description an Image takes, in characters. */
export const MAX_DESCRIPTION = 20000;

/** The Wall's own settings (docs/architecture/settings.md); stored in the file, changed as Changes. */
export interface WallSettings {
  name: string;
  description: string;
  /** "auto", or one #RRGGBB colour for every Placeholder Image without a colour of its own. */
  placeholderPalette: string;
  drawLinks: boolean;
}

/** What the dashboard draws from. */
export interface Scene {
  name: string;
  settings: WallSettings;
  changeId: number;
  images: (Image & { pw: number; ph: number; moving: Moving })[];
  links: Link[];
  stacks: Stack[];
  canUndo: boolean;
  canRedo: boolean;
}

export interface AddImageInput {
  caption?: string;
  description?: string;
  picture?: Picture;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  color?: string;
}

/** Longest side of a new Image with a picture, and the size of a Placeholder Image. */
export const PICTURE_SIDE = 240;
export const PLACEHOLDER_SIZE: [number, number] = [200, 120];
const GAP = 40;
export const MIN_SIDE = 16;

type ImageRow = { id: number; caption: string; description: string; x: number; y: number; w: number; h: number; z: number; color: string | null; stack_id: number | null; picture_id: number | null };
const toImage = (r: ImageRow): Image => ({ id: r.id, caption: r.caption, description: r.description ?? "", x: r.x, y: r.y, w: r.w, h: r.h, z: r.z, color: r.color, stackId: r.stack_id, pictureId: r.picture_id });

function cleanDescription(text: string): string {
  const d = text.replace(/\r\n/g, "\n").trim();
  if (d.length > MAX_DESCRIPTION) throw new WallError(`A Description can be at most ${MAX_DESCRIPTION} characters.`);
  return d;
}

export class Wall {
  readonly file: WallFile;
  readonly actor: Actor;

  private constructor(file: WallFile, actor: Actor) {
    this.file = file;
    this.actor = actor;
  }

  static create(path: string, name: string, actor: Actor): Wall {
    return new Wall(WallFile.create(path, name, actor), actor);
  }

  static open(path: string, actor: Actor): Wall {
    return new Wall(WallFile.open(path), actor);
  }

  get path(): string {
    return this.file.path;
  }
  get name(): string {
    return this.file.name;
  }
  close(): void {
    this.file.close();
  }

  // ---- reading

  images(): Image[] {
    return this.file.all<ImageRow>("SELECT * FROM images ORDER BY z, id").map(toImage);
  }

  image(id: number): Image {
    const row = this.file.get<ImageRow>("images", id);
    if (!row) throw new WallError(`There is no Image ${id} on this Wall.`);
    return toImage(row);
  }

  links(): Link[] {
    return this.file.all<{ id: number; from_id: number; to_id: number; label: string; color: string | null }>("SELECT * FROM links ORDER BY id").map((r) => ({ id: r.id, from: r.from_id, to: r.to_id, label: r.label, color: r.color }));
  }

  stacks(): Stack[] {
    const members = new Map<number, number[]>();
    for (const i of this.images()) if (i.stackId !== null) (members.get(i.stackId) ?? members.set(i.stackId, []).get(i.stackId)!).push(i.id);
    return this.file.all<{ id: number; name: string; top_id: number | null; fanned: number }>("SELECT * FROM stacks ORDER BY id").map((r) => ({ id: r.id, name: r.name, top: r.top_id, fanned: r.fanned === 1, members: members.get(r.id) ?? [] }));
  }

  stack(who: string | number): Stack {
    const all = this.stacks();
    const text = String(who).trim();
    const byId = /^S?(\d+)$/i.exec(text);
    const found = (byId && all.find((s) => s.id === Number(byId[1]))) || all.filter((s) => s.name.toLowerCase() === text.toLowerCase());
    const list = Array.isArray(found) ? found : [found];
    if (list.length === 0) throw new WallError(`There is no Stack "${text}" on this Wall.`);
    if (list.length > 1) throw new WallError(`More than one Stack is called "${text}"; use its id (S${list.map((s) => s.id).join(" or S")}).`);
    return list[0]!;
  }

  picture(id: number): (PictureInfo & { bytes: Uint8Array }) | undefined {
    const r = this.file.one<Omit<PictureInfo, "animated"> & { animated: number; bytes: Uint8Array }>("SELECT id, mime, width, height, animated, bytes FROM pictures WHERE id = ?", id);
    return r && { ...r, animated: r.animated === 1 };
  }

  pictureInfo(id: number | null): PictureInfo | undefined {
    if (id === null) return undefined;
    const r = this.file.one<Omit<PictureInfo, "animated"> & { animated: number }>("SELECT id, mime, width, height, animated FROM pictures WHERE id = ?", id);
    return r && { ...r, animated: r.animated === 1 };
  }

  /** A picture's type and size in bytes, without reading its bytes (for Range requests). */
  pictureMeta(id: number): { mime: string; size: number } | undefined {
    return this.file.one<{ mime: string; size: number }>("SELECT mime, length(bytes) AS size FROM pictures WHERE id = ?", id);
  }

  /** `length` bytes of a picture from offset `start`, read by SQLite itself so the rest is never loaded. */
  pictureSlice(id: number, start: number, length: number): Uint8Array {
    return this.file.one<{ part: Uint8Array }>("SELECT substr(bytes, ?, ?) AS part FROM pictures WHERE id = ?", start + 1, length, id)?.part ?? new Uint8Array(0);
  }

  /** Finds an Image by id ("3" or "I3") or by exact Caption (case ignored). */
  find(who: string | number): Image {
    const text = String(who).trim();
    const images = this.images();
    const byId = /^I?(\d+)$/i.exec(text);
    if (byId) {
      const hit = images.find((i) => i.id === Number(byId[1]));
      if (hit) return hit;
    }
    const named = images.filter((i) => i.caption.toLowerCase() === text.toLowerCase());
    if (named.length === 1) return named[0]!;
    if (named.length > 1) throw new WallError(`More than one Image is called "${text}"; use an id (${named.map((i) => i.id).join(", ")}).`);
    throw new WallError(`There is no Image "${text}" on this Wall. See them with: wallmap list`);
  }

  findMany(who: (string | number)[]): Image[] {
    // the same Image named twice counts once
    const seen = new Set<number>();
    return who.map((w) => this.find(w)).filter((i) => !seen.has(i.id) && !!seen.add(i.id));
  }

  scene(): Scene {
    const images = this.images().map((i) => {
      const p = this.pictureInfo(i.pictureId);
      return { ...i, pw: p?.width ?? 0, ph: p?.height ?? 0, moving: (p?.mime.startsWith("video/") ? "video" : p?.animated ? "animated" : null) as Moving };
    });
    return {
      name: this.name,
      settings: this.settings(),
      changeId: this.file.one<{ id: number | null }>("SELECT MAX(id) AS id FROM changes")?.id ?? 0,
      images,
      links: this.links(),
      stacks: this.stacks(),
      canUndo: canUndo(this.file),
      canRedo: canRedo(this.file),
    };
  }

  describe(i: Image): string {
    const kind = i.pictureId === null ? "placeholder" : "picture";
    const stack = i.stackId !== null ? `, stack ${this.file.get<{ name: string }>("stacks", i.stackId)?.name ?? i.stackId}` : "";
    const note = i.description ? `  - ${i.description.replace(/\s+/g, " ").slice(0, 80)}${i.description.length > 80 ? "..." : ""}` : "";
    return `${i.id}  ${i.caption || "(no Caption)"}  [${kind}] at ${round(i.x)},${round(i.y)} size ${round(i.w)}x${round(i.h)}${stack}${note}`;
  }

  // ---- writing: Images

  /** Where a new Image goes when no place is given: right of everything, on the top row. */
  freeSpot(w: number): [number, number] {
    const row = this.file.one<{ right: number | null; top: number | null }>("SELECT MAX(x + w) AS right, MIN(y) AS top FROM images");
    return row?.right == null ? [0, 0] : [row.right + GAP, row.top ?? 0];
  }

  addImage(input: AddImageInput): Image {
    const caption = (input.caption ?? "").trim();
    const description = cleanDescription(input.description ?? "");
    if (!input.picture && !caption) throw new WallError("An Image needs a picture or a Caption.");
    let [w, h] = input.picture ? fitSide(input.picture.width, input.picture.height, PICTURE_SIDE) : PLACEHOLDER_SIZE;
    if (input.w !== undefined && input.h !== undefined) [w, h] = [input.w, input.h];
    else if (input.w !== undefined) [w, h] = [input.w, (input.w * h) / w];
    else if (input.h !== undefined) [w, h] = [(input.h * w) / h, input.h];
    if (!(w >= 1 && h >= 1)) throw new WallError("An Image must be at least 1 wide and 1 high.");
    const color = input.color === undefined ? null : parseColour(input.color);
    if (input.color !== undefined && !color) throw new WallError(`"${input.color}" is not a colour. Use a name (blue) or #rrggbb.`);
    const [fx, fy] = this.freeSpot(w);
    const x = input.x ?? fx;
    const y = input.y ?? fy;
    const verb = input.picture ? "Added Image" : "Added Placeholder Image";
    const id = this.file.change(this.actor, `${verb} "${caption || "(no Caption)"}"`, (wr) => {
      const pictureId = input.picture ? this.file.storePicture(input.picture.bytes, input.picture.mime, input.picture.width, input.picture.height, input.picture.animated) : null;
      const z = (this.file.one<{ z: number | null }>("SELECT MAX(z) AS z FROM images")?.z ?? 0) + 1;
      return wr.insert("images", { caption, description, x, y, w, h, z, color, stack_id: null, picture_id: pictureId });
    });
    return this.image(id);
  }

  setCaption(who: string | number, caption: string): Image {
    const i = this.find(who);
    this.file.change(this.actor, `Changed the Caption of "${i.caption || i.id}" to "${caption}"`, (w) => w.update("images", i.id, { caption: caption.trim() }));
    return this.image(i.id);
  }

  /** Sets an Image's Description (the longer text); an empty text clears it. One Change. */
  setDescription(who: string | number, description: string): Image {
    const i = this.find(who);
    const text = cleanDescription(description);
    this.file.change(this.actor, `Changed the Description of "${i.caption || i.id}"`, (w) => w.update("images", i.id, { description: text }));
    return this.image(i.id);
  }

  setColour(who: string | number, colour: string | null): Image {
    const i = this.find(who);
    const c = colour === null ? null : parseColour(colour);
    if (colour !== null && !c) throw new WallError(`"${colour}" is not a colour. Use a name (blue) or #rrggbb.`);
    this.file.change(this.actor, `Coloured "${i.caption || i.id}" ${c ?? "automatic"}`, (w) => w.update("images", i.id, { color: c }));
    return this.image(i.id);
  }

  /** Moves Images (and everything in their Stacks) to a place, or by an amount. Moving one Image of a Stack moves the whole Stack. */
  move(who: (string | number)[], to: { x: number; y: number } | { dx: number; dy: number }): Image[] {
    const picked = this.findMany(who);
    if (picked.length === 0) throw new WallError("Name at least one Image to move.");
    const all = this.withStacks(picked);
    const anchor = picked[0]!;
    const [dx, dy] = "dx" in to ? [to.dx, to.dy] : [to.x - anchor.x, to.y - anchor.y];
    if (![dx, dy].every(Number.isFinite)) throw new WallError("A position must be numbers.");
    const label = picked.length === 1 ? `"${anchor.caption || anchor.id}"` : `${picked.length} Images`;
    this.file.change(this.actor, `Moved ${label}`, (w) => {
      for (const i of all) w.update("images", i.id, { x: i.x + dx, y: i.y + dy });
    });
    return all.map((i) => this.image(i.id));
  }

  /**
   * Lays Images out in a pattern as ONE Change. A gathered Stack moves as one unit (any member picks the whole Stack);
   * a fanned Stack's Images are arranged one by one. `who` is the Images to arrange, or "all" for the whole Wall.
   */
  arrange(who: (string | number)[] | "all", pattern: Pattern, gap: number = DEFAULT_GAP): Image[] {
    const picked = who === "all" ? this.images() : this.findMany(who);
    if (picked.length === 0) throw new WallError("There are no Images to arrange.");
    const stacks = new Map(this.stacks().map((s) => [s.id, s]));
    const all = new Map(this.images().map((i) => [i.id, i]));
    const units = new Map<number, Image[]>(); // unit id (first Image) -> its Images
    const seen = new Set<number>();
    for (const i of picked) {
      const s = i.stackId === null ? undefined : stacks.get(i.stackId);
      const members = s && !s.fanned ? s.members.map((m) => all.get(m)!).filter(Boolean) : [i];
      if (members.some((m) => seen.has(m.id))) continue;
      members.forEach((m) => seen.add(m.id));
      units.set(members[0]!.id, members);
    }
    const boxes: Box[] = [...units].map(([id, ms]) => {
      const x = Math.min(...ms.map((m) => m.x));
      const y = Math.min(...ms.map((m) => m.y));
      return { id, x, y, w: Math.max(...ms.map((m) => m.x + m.w)) - x, h: Math.max(...ms.map((m) => m.y + m.h)) - y };
    });
    let spots;
    try {
      spots = arrangeBoxes(boxes, pattern, gap);
    } catch (e) {
      throw new WallError((e as Error).message);
    }
    const box = new Map(boxes.map((b) => [b.id, b]));
    return this.batch(`Arranged ${seen.size} Image${seen.size === 1 ? "" : "s"} as a ${pattern}`, () => {
      for (const sp of spots) {
        const b = box.get(sp.id)!;
        const dx = sp.x - b.x;
        const dy = sp.y - b.y;
        if (dx === 0 && dy === 0) continue;
        // only the place changes, so an Image smaller than MIN_SIDE (from an older file or an import) is no obstacle
        for (const m of units.get(sp.id)!) this.file.change(this.actor, `Moved "${m.caption || m.id}"`, (w) => w.update("images", m.id, { x: m.x + dx, y: m.y + dy }));
      }
      return [...seen].map((id) => this.image(id));
    });
  }

  /** The Images plus every other member of their Stacks. */
  private withStacks(picked: Image[]): Image[] {
    const stackIds = new Set(picked.filter((i) => i.stackId !== null).map((i) => i.stackId));
    if (stackIds.size === 0) return picked;
    const seen = new Set(picked.map((i) => i.id));
    return [...picked, ...this.images().filter((i) => i.stackId !== null && stackIds.has(i.stackId) && !seen.has(i.id))];
  }

  /** Sets an Image's size; give one side to keep its shape. */
  resize(who: string | number, size: { w?: number; h?: number }): Image {
    const i = this.find(who);
    let { w, h } = size;
    if (w === undefined && h === undefined) throw new WallError("Give a width, a height, or both.");
    if (w === undefined) w = (h! * i.w) / i.h;
    if (h === undefined) h = (w * i.h) / i.w;
    if (!(w >= MIN_SIDE && h >= MIN_SIDE)) throw new WallError(`An Image must be at least ${MIN_SIDE} wide and ${MIN_SIDE} high.`);
    this.file.change(this.actor, `Resized "${i.caption || i.id}" to ${round(w)}x${round(h)}`, (wr) => wr.update("images", i.id, { w, h }));
    return this.image(i.id);
  }

  /** Sets position and size together (the dashboard's resize handles). */
  place(who: string | number, box: { x: number; y: number; w: number; h: number }): Image {
    const i = this.find(who);
    if (!(box.w >= MIN_SIDE && box.h >= MIN_SIDE)) throw new WallError(`An Image must be at least ${MIN_SIDE} wide and ${MIN_SIDE} high.`);
    this.file.change(this.actor, `Resized "${i.caption || i.id}"`, (w) => w.update("images", i.id, box));
    return this.image(i.id);
  }

  /** Brings Images to the front or sends them to the back, keeping their order among themselves. */
  order(who: (string | number)[], to: "front" | "back"): Image[] {
    const picked = this.findMany(who).sort((a, b) => a.z - b.z || a.id - b.id);
    const all = this.images();
    const lo = Math.min(...all.map((i) => i.z));
    const hi = Math.max(...all.map((i) => i.z));
    this.file.change(this.actor, `Sent ${picked.length === 1 ? `"${picked[0]!.caption || picked[0]!.id}"` : `${picked.length} Images`} to the ${to}`, (w) => {
      picked.forEach((i, n) => w.update("images", i.id, { z: to === "front" ? hi + 1 + n : lo - picked.length + n }));
    });
    return picked.map((i) => this.image(i.id));
  }

  /** Gives an Image a picture (a Placeholder Image becomes a picture Image; place, size, Stack and Links stay). */
  setPicture(who: string | number, picture: Picture, keepSize = true): Image {
    const i = this.find(who);
    this.file.change(this.actor, `Gave "${i.caption || i.id}" a picture`, (w) => {
      const pictureId = this.file.storePicture(picture.bytes, picture.mime, picture.width, picture.height, picture.animated);
      const size = keepSize || i.pictureId !== null ? {} : fitInto(picture.width, picture.height, i.w, i.h);
      w.update("images", i.id, { picture_id: pictureId, ...size });
    });
    return this.image(i.id);
  }

  remove(who: (string | number)[]): Image[] {
    const picked = this.findMany(who);
    const ids = new Set(picked.map((i) => i.id));
    this.file.change(this.actor, picked.length === 1 ? `Removed "${picked[0]!.caption || picked[0]!.id}"` : `Removed ${picked.length} Images`, (w) => {
      for (const l of this.links()) if (ids.has(l.from) || ids.has(l.to)) w.delete("links", l.id);
      for (const s of this.stacks()) {
        const left = s.members.filter((m) => !ids.has(m));
        if (left.length === s.members.length) continue;
        if (left.length < 2) {
          for (const m of left) w.update("images", m, { stack_id: null });
          w.delete("stacks", s.id);
        } else if (s.top !== null && ids.has(s.top)) w.update("stacks", s.id, { top_id: left[left.length - 1]! });
      }
      for (const i of picked) w.delete("images", i.id);
    });
    return picked;
  }

  // ---- writing: Links

  link(from: string | number, to: string | number, opts: { label?: string; color?: string } = {}): Link {
    const a = this.find(from);
    const b = this.find(to);
    if (a.id === b.id) throw new WallError("A Link needs two different Images.");
    if (this.links().some((l) => l.from === a.id && l.to === b.id)) throw new WallError(`There is already a Link from "${a.caption}" to "${b.caption}". Change it with: wallmap link ... --label`);
    const color = opts.color === undefined ? null : parseColour(opts.color);
    if (opts.color !== undefined && !color) throw new WallError(`"${opts.color}" is not a colour. Use a name (blue) or #rrggbb.`);
    const id = this.file.change(this.actor, `Linked "${a.caption || a.id}" to "${b.caption || b.id}"${opts.label ? ` (${opts.label})` : ""}`, (w) =>
      w.insert("links", { from_id: a.id, to_id: b.id, label: (opts.label ?? "").trim(), color }),
    );
    return this.links().find((l) => l.id === id)!;
  }

  /** Changes a Link's label or colour (null clears the colour). */
  updateLink(id: number, opts: { label?: string; color?: string | null }): Link {
    const l = this.links().find((x) => x.id === id);
    if (!l) throw new WallError(`There is no Link ${id}.`);
    const patch: Record<string, string | null> = {};
    if (opts.label !== undefined) patch.label = opts.label.trim();
    if (opts.color !== undefined) {
      const c = opts.color === null ? null : parseColour(opts.color);
      if (opts.color !== null && !c) throw new WallError(`"${opts.color}" is not a colour. Use a name (blue) or #rrggbb.`);
      patch.color = c;
    }
    this.file.change(this.actor, `Changed Link ${id}`, (w) => w.update("links", id, patch));
    return this.links().find((x) => x.id === id)!;
  }

  linkBetween(from: string | number, to: string | number): Link {
    const a = this.find(from);
    const b = this.find(to);
    const l = this.links().find((x) => x.from === a.id && x.to === b.id);
    if (!l) throw new WallError(`There is no Link from "${a.caption}" to "${b.caption}".`);
    return l;
  }

  unlink(from: string | number, to: string | number): Link {
    const l = this.linkBetween(from, to);
    this.file.change(this.actor, `Removed Link ${l.id}`, (w) => w.delete("links", l.id));
    return l;
  }

  removeLink(id: number): void {
    if (!this.links().some((l) => l.id === id)) throw new WallError(`There is no Link ${id}.`);
    this.file.change(this.actor, `Removed Link ${id}`, (w) => w.delete("links", id));
  }

  // ---- writing: Stacks

  createStack(name: string, who: (string | number)[]): Stack {
    const picked = this.findMany(who);
    if (!name.trim()) throw new WallError("A Stack needs a name.");
    if (picked.length < 2) throw new WallError("A Stack needs at least two Images.");
    if (this.stacks().some((s) => s.name.toLowerCase() === name.trim().toLowerCase())) throw new WallError(`There is already a Stack called "${name}".`);
    const taken = picked.find((i) => i.stackId !== null);
    if (taken) throw new WallError(`"${taken.caption || taken.id}" is already in a Stack. Take it out first: wallmap stack remove`);
    const top = [...picked].sort((a, b) => b.z - a.z)[0]!;
    const id = this.file.change(this.actor, `Made Stack "${name.trim()}" of ${picked.length} Images`, (w) => {
      const sid = w.insert("stacks", { name: name.trim(), top_id: top.id, fanned: 0 });
      for (const i of picked) w.update("images", i.id, { stack_id: sid });
      return sid;
    });
    return this.stack(id);
  }

  addToStack(stack: string | number, who: (string | number)[]): Stack {
    const s = this.stack(stack);
    const picked = this.findMany(who);
    const taken = picked.find((i) => i.stackId !== null);
    if (taken) throw new WallError(`"${taken.caption || taken.id}" is already in a Stack.`);
    this.file.change(this.actor, `Added ${picked.length} Image${picked.length === 1 ? "" : "s"} to Stack "${s.name}"`, (w) => {
      for (const i of picked) w.update("images", i.id, { stack_id: s.id });
    });
    return this.stack(s.id);
  }

  /** Takes Images out of their Stacks; a Stack left with fewer than two Images is dissolved. */
  removeFromStack(who: (string | number)[]): void {
    const picked = this.findMany(who).filter((i) => i.stackId !== null);
    if (picked.length === 0) throw new WallError("None of those Images is in a Stack.");
    const out = new Set(picked.map((i) => i.id));
    this.file.change(this.actor, `Took ${picked.length} Image${picked.length === 1 ? "" : "s"} out of a Stack`, (w) => {
      for (const s of this.stacks()) {
        const left = s.members.filter((m) => !out.has(m));
        if (left.length === s.members.length) continue;
        for (const i of picked) if (i.stackId === s.id) w.update("images", i.id, { stack_id: null });
        if (left.length < 2) {
          for (const m of left) w.update("images", m, { stack_id: null });
          w.delete("stacks", s.id);
        } else if (s.top !== null && out.has(s.top)) w.update("stacks", s.id, { top_id: left[left.length - 1]! });
      }
    });
  }

  /** Dissolves a Stack; its Images stay where they are. */
  deleteStack(stack: string | number): void {
    const s = this.stack(stack);
    this.file.change(this.actor, `Dissolved Stack "${s.name}"`, (w) => {
      for (const m of s.members) w.update("images", m, { stack_id: null });
      w.delete("stacks", s.id);
    });
  }

  setStackTop(stack: string | number, who: string | number): Stack {
    const s = this.stack(stack);
    const i = this.find(who);
    if (i.stackId !== s.id) throw new WallError(`"${i.caption}" is not in Stack "${s.name}".`);
    this.file.change(this.actor, `Put "${i.caption || i.id}" on top of Stack "${s.name}"`, (w) => w.update("stacks", s.id, { top_id: i.id }));
    return this.stack(s.id);
  }

  renameStack(stack: string | number, name: string): Stack {
    const s = this.stack(stack);
    if (!name.trim()) throw new WallError("A Stack needs a name.");
    this.file.change(this.actor, `Renamed Stack "${s.name}" to "${name.trim()}"`, (w) => w.update("stacks", s.id, { name: name.trim() }));
    return this.stack(s.id);
  }

  /** Spreads a Stack's Images out in a row beside the top Image, so each can be seen. */
  fan(stack: string | number): Stack {
    const s = this.stack(stack);
    const members = s.members.map((m) => this.image(m));
    const top = members.find((m) => m.id === s.top) ?? members[0]!;
    const rest = [top, ...members.filter((m) => m.id !== top.id)];
    this.file.change(this.actor, `Fanned out Stack "${s.name}"`, (w) => {
      let x = top.x;
      for (const m of rest) {
        w.update("images", m.id, { x, y: top.y });
        x += m.w + GAP / 2;
      }
      w.update("stacks", s.id, { fanned: 1 });
    });
    return this.stack(s.id);
  }

  /** Gathers a Stack's Images into one pile at the top Image's place. */
  gather(stack: string | number): Stack {
    const s = this.stack(stack);
    const members = s.members.map((m) => this.image(m));
    const top = members.find((m) => m.id === s.top) ?? members[0]!;
    this.file.change(this.actor, `Gathered Stack "${s.name}"`, (w) => {
      for (const m of members) w.update("images", m.id, { x: top.x, y: top.y });
      w.update("stacks", s.id, { fanned: 0 });
    });
    return this.stack(s.id);
  }

  // ---- Wall

  rename(name: string): void {
    if (!name.trim()) throw new WallError("A Wall needs a name.");
    this.file.change(this.actor, `Renamed the Wall to "${name.trim()}"`, (w) => {
      const row = this.file.one<{ id: number }>("SELECT id FROM meta WHERE key = 'name'");
      if (row) w.update("meta", row.id, { value: name.trim() });
      else w.insert("meta", { key: "name", value: name.trim() });
    });
  }

  /** The Wall's settings: what is stored, else the defaults. */
  settings(): WallSettings {
    const out: Record<string, SettingValue> = { ...defaults(WALL), name: this.name };
    for (const key of Object.keys(WALL)) {
      if (key === "name") continue;
      const raw = this.file.meta(`s_${key}`);
      if (raw === undefined) continue;
      try {
        out[key] = checkValue(WALL, key, JSON.parse(raw));
      } catch {
        // a stored value that no longer fits means the default
      }
    }
    return out as unknown as WallSettings;
  }

  /** Changes some Wall settings as ONE Change (values checked first, all or none). An AI may call this; personal settings are refused. */
  setSettings(patch: Record<string, unknown>): WallSettings {
    const checked: Record<string, SettingValue> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (isPersonalKey(key)) throw new WallError(`"${key}" is a personal setting. Only the person using Wallmap can change it (Settings in the page, or wallmap settings --personal).`);
      try {
        checked[key] = checkValue(WALL, key, value);
      } catch (error) {
        if (error instanceof SettingsError) throw new WallError(error.message);
        throw error;
      }
    }
    if (checked.name !== undefined && !String(checked.name).trim()) throw new WallError("A Wall needs a name.");
    const keys = Object.keys(checked);
    if (keys.length === 0) throw new WallError("Give at least one setting.");
    const now = this.settings();
    const changed = keys.filter((k) => (now as unknown as Record<string, SettingValue>)[k] !== checked[k]);
    if (changed.length === 0) return now;
    this.file.change(this.actor, `Changed Wall settings: ${changed.join(", ")}`, (w) => {
      for (const key of changed) this.putMeta(w, key === "name" ? "name" : `s_${key}`, key === "name" ? String(checked[key]) : JSON.stringify(checked[key]));
    });
    return this.settings();
  }

  /** Puts the Wall's settings back to the defaults, as one Change (the name stays). */
  resetSettings(): WallSettings {
    const rows = this.file.all<{ id: number }>("SELECT id FROM meta WHERE key LIKE 's\\_%' ESCAPE '\\'");
    this.file.change(this.actor, "Put the Wall's settings back to the defaults", (w) => {
      for (const r of rows) w.delete("meta", r.id);
    });
    return this.settings();
  }

  private putMeta(w: import("./store/wallFile.js").Writer, key: string, value: string): void {
    const row = this.file.one<{ id: number }>("SELECT id FROM meta WHERE key = ?", key);
    if (row) w.update("meta", row.id, { value });
    else w.insert("meta", { key, value });
  }

  /** Runs several writes as ONE Change (one undo takes them all back). */
  batch<T>(summary: string, fn: () => T): T {
    return this.file.batch(this.actor, summary, fn);
  }

  // ---- history

  history(limit = 20): ChangeInfo[] {
    return listChanges(this.file, limit);
  }
  undo(): ChangeInfo {
    return this.wrap(() => undoChange(this.file, this.actor));
  }
  redo(): ChangeInfo {
    return this.wrap(() => redoChange(this.file));
  }
  private wrap<T>(fn: () => T): T {
    try {
      return fn();
    } catch (error) {
      // instanceof, not the class name: the bundled CLI is minified, which renames classes
      if (error instanceof HistoryError) throw new WallError(error.message);
      throw error;
    }
  }
}

export { WallFileError };

export function fitSide(w: number, h: number, side: number): [number, number] {
  const k = Math.min(1, side / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

function fitInto(pw: number, ph: number, w: number, h: number): { w: number; h: number } {
  // keep the Image's area about the same, but take the picture's shape
  const area = w * h;
  const nh = Math.sqrt(area * (ph / pw));
  return { w: Math.round((nh * pw) / ph), h: Math.round(nh) };
}

const round = (n: number) => Math.round(n * 10) / 10;
