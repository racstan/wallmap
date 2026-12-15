// A Board: Images, Links and Stacks on an infinite canvas, kept in one .wallmap file. Every write
// is one Change (BoardFile.change), so it is recorded with who made it and can be undone and redone.
import { BoardFile, BoardFileError, type Actor } from "./store/boardFile.js";
import { canRedo, canUndo, listChanges, redo as redoChange, undo as undoChange, type ChangeInfo } from "./history.js";
import { parseColour } from "./model/colour.js";
import type { Picture } from "./images/source.js";
import { BOARD, checkValue, defaults, isPersonalKey, SettingsError, type SettingValue } from "./settings/spec.js";

export class BoardError extends Error {}

export interface Image {
  id: number;
  caption: string;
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
}

/** The Board's own settings (docs/architecture/settings.md); stored in the file, changed as Changes. */
export interface BoardSettings {
  name: string;
  description: string;
  /** "auto", or one #RRGGBB colour for every Placeholder Image without a colour of its own. */
  placeholderPalette: string;
  drawLinks: boolean;
}

/** What the dashboard draws from. */
export interface Scene {
  name: string;
  settings: BoardSettings;
  changeId: number;
  images: (Image & { pw: number; ph: number })[];
  links: Link[];
  stacks: Stack[];
  canUndo: boolean;
  canRedo: boolean;
}

export interface AddImageInput {
  caption?: string;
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

type ImageRow = { id: number; caption: string; x: number; y: number; w: number; h: number; z: number; color: string | null; stack_id: number | null; picture_id: number | null };
const toImage = (r: ImageRow): Image => ({ id: r.id, caption: r.caption, x: r.x, y: r.y, w: r.w, h: r.h, z: r.z, color: r.color, stackId: r.stack_id, pictureId: r.picture_id });

export class Board {
  readonly file: BoardFile;
  readonly actor: Actor;

  private constructor(file: BoardFile, actor: Actor) {
    this.file = file;
    this.actor = actor;
  }

  static create(path: string, name: string, actor: Actor): Board {
    return new Board(BoardFile.create(path, name, actor), actor);
  }

  static open(path: string, actor: Actor): Board {
    return new Board(BoardFile.open(path), actor);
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
    if (!row) throw new BoardError(`There is no Image ${id} on this Board.`);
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
    if (list.length === 0) throw new BoardError(`There is no Stack "${text}" on this Board.`);
    if (list.length > 1) throw new BoardError(`More than one Stack is called "${text}"; use its id (S${list.map((s) => s.id).join(" or S")}).`);
    return list[0]!;
  }

  picture(id: number): (PictureInfo & { bytes: Uint8Array }) | undefined {
    return this.file.one<PictureInfo & { bytes: Uint8Array }>("SELECT id, mime, width, height, bytes FROM pictures WHERE id = ?", id);
  }

  pictureInfo(id: number | null): PictureInfo | undefined {
    return id === null ? undefined : this.file.one<PictureInfo>("SELECT id, mime, width, height FROM pictures WHERE id = ?", id);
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
    if (named.length > 1) throw new BoardError(`More than one Image is called "${text}"; use an id (${named.map((i) => i.id).join(", ")}).`);
    throw new BoardError(`There is no Image "${text}" on this Board. See them with: wallmap list`);
  }

  findMany(who: (string | number)[]): Image[] {
    return who.map((w) => this.find(w));
  }

  scene(): Scene {
    const images = this.images().map((i) => {
      const p = this.pictureInfo(i.pictureId);
      return { ...i, pw: p?.width ?? 0, ph: p?.height ?? 0 };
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
    return `${i.id}  ${i.caption || "(no Caption)"}  [${kind}] at ${round(i.x)},${round(i.y)} size ${round(i.w)}x${round(i.h)}${stack}`;
  }

  // ---- writing: Images

  /** Where a new Image goes when no place is given: right of everything, on the top row. */
  freeSpot(w: number): [number, number] {
    const row = this.file.one<{ right: number | null; top: number | null }>("SELECT MAX(x + w) AS right, MIN(y) AS top FROM images");
    return row?.right == null ? [0, 0] : [row.right + GAP, row.top ?? 0];
  }

  addImage(input: AddImageInput): Image {
    const caption = (input.caption ?? "").trim();
    if (!input.picture && !caption) throw new BoardError("An Image needs a picture or a Caption.");
    let [w, h] = input.picture ? fitSide(input.picture.width, input.picture.height, PICTURE_SIDE) : PLACEHOLDER_SIZE;
    if (input.w !== undefined && input.h !== undefined) [w, h] = [input.w, input.h];
    else if (input.w !== undefined) [w, h] = [input.w, (input.w * h) / w];
    else if (input.h !== undefined) [w, h] = [(input.h * w) / h, input.h];
    if (!(w >= 1 && h >= 1)) throw new BoardError("An Image must be at least 1 wide and 1 high.");
    const color = input.color === undefined ? null : parseColour(input.color);
    if (input.color !== undefined && !color) throw new BoardError(`"${input.color}" is not a colour. Use a name (blue) or #rrggbb.`);
    const [fx, fy] = this.freeSpot(w);
    const x = input.x ?? fx;
    const y = input.y ?? fy;
    const verb = input.picture ? "Added Image" : "Added Placeholder Image";
    const id = this.file.change(this.actor, `${verb} "${caption || "(no Caption)"}"`, (wr) => {
      const pictureId = input.picture ? this.file.storePicture(input.picture.bytes, input.picture.mime, input.picture.width, input.picture.height) : null;
      const z = (this.file.one<{ z: number | null }>("SELECT MAX(z) AS z FROM images")?.z ?? 0) + 1;
      return wr.insert("images", { caption, x, y, w, h, z, color, stack_id: null, picture_id: pictureId });
    });
    return this.image(id);
  }

  setCaption(who: string | number, caption: string): Image {
    const i = this.find(who);
    this.file.change(this.actor, `Changed the Caption of "${i.caption || i.id}" to "${caption}"`, (w) => w.update("images", i.id, { caption: caption.trim() }));
    return this.image(i.id);
  }

  setColour(who: string | number, colour: string | null): Image {
    const i = this.find(who);
    const c = colour === null ? null : parseColour(colour);
    if (colour !== null && !c) throw new BoardError(`"${colour}" is not a colour. Use a name (blue) or #rrggbb.`);
    this.file.change(this.actor, `Coloured "${i.caption || i.id}" ${c ?? "automatic"}`, (w) => w.update("images", i.id, { color: c }));
    return this.image(i.id);
  }

  /** Moves Images (and everything in their Stacks) to a place, or by an amount. Moving one Image of a Stack moves the whole Stack. */
  move(who: (string | number)[], to: { x: number; y: number } | { dx: number; dy: number }): Image[] {
    const picked = this.findMany(who);
    const all = this.withStacks(picked);
    const anchor = picked[0]!;
    const [dx, dy] = "dx" in to ? [to.dx, to.dy] : [to.x - anchor.x, to.y - anchor.y];
    if (![dx, dy].every(Number.isFinite)) throw new BoardError("A position must be numbers.");
    const label = picked.length === 1 ? `"${anchor.caption || anchor.id}"` : `${picked.length} Images`;
    this.file.change(this.actor, `Moved ${label}`, (w) => {
      for (const i of all) w.update("images", i.id, { x: i.x + dx, y: i.y + dy });
    });
    return all.map((i) => this.image(i.id));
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
    if (w === undefined && h === undefined) throw new BoardError("Give a width, a height, or both.");
    if (w === undefined) w = (h! * i.w) / i.h;
    if (h === undefined) h = (w * i.h) / i.w;
    if (!(w >= MIN_SIDE && h >= MIN_SIDE)) throw new BoardError(`An Image must be at least ${MIN_SIDE} wide and ${MIN_SIDE} high.`);
    this.file.change(this.actor, `Resized "${i.caption || i.id}" to ${round(w)}x${round(h)}`, (wr) => wr.update("images", i.id, { w, h }));
    return this.image(i.id);
  }

  /** Sets position and size together (the dashboard's resize handles). */
  place(who: string | number, box: { x: number; y: number; w: number; h: number }): Image {
    const i = this.find(who);
    if (!(box.w >= MIN_SIDE && box.h >= MIN_SIDE)) throw new BoardError(`An Image must be at least ${MIN_SIDE} wide and ${MIN_SIDE} high.`);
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
      const pictureId = this.file.storePicture(picture.bytes, picture.mime, picture.width, picture.height);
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
    if (a.id === b.id) throw new BoardError("A Link needs two different Images.");
    if (this.links().some((l) => l.from === a.id && l.to === b.id)) throw new BoardError(`There is already a Link from "${a.caption}" to "${b.caption}". Change it with: wallmap link ... --label`);
    const color = opts.color === undefined ? null : parseColour(opts.color);
    if (opts.color !== undefined && !color) throw new BoardError(`"${opts.color}" is not a colour. Use a name (blue) or #rrggbb.`);
    const id = this.file.change(this.actor, `Linked "${a.caption || a.id}" to "${b.caption || b.id}"${opts.label ? ` (${opts.label})` : ""}`, (w) =>
      w.insert("links", { from_id: a.id, to_id: b.id, label: (opts.label ?? "").trim(), color }),
    );
    return this.links().find((l) => l.id === id)!;
  }

  /** Changes a Link's label or colour (null clears the colour). */
  updateLink(id: number, opts: { label?: string; color?: string | null }): Link {
    const l = this.links().find((x) => x.id === id);
    if (!l) throw new BoardError(`There is no Link ${id}.`);
    const patch: Record<string, string | null> = {};
    if (opts.label !== undefined) patch.label = opts.label.trim();
    if (opts.color !== undefined) {
      const c = opts.color === null ? null : parseColour(opts.color);
      if (opts.color !== null && !c) throw new BoardError(`"${opts.color}" is not a colour. Use a name (blue) or #rrggbb.`);
      patch.color = c;
    }
    this.file.change(this.actor, `Changed Link ${id}`, (w) => w.update("links", id, patch));
    return this.links().find((x) => x.id === id)!;
  }

  linkBetween(from: string | number, to: string | number): Link {
    const a = this.find(from);
    const b = this.find(to);
    const l = this.links().find((x) => x.from === a.id && x.to === b.id);
    if (!l) throw new BoardError(`There is no Link from "${a.caption}" to "${b.caption}".`);
    return l;
  }

  unlink(from: string | number, to: string | number): Link {
    const l = this.linkBetween(from, to);
    this.file.change(this.actor, `Removed Link ${l.id}`, (w) => w.delete("links", l.id));
    return l;
  }

  removeLink(id: number): void {
    if (!this.links().some((l) => l.id === id)) throw new BoardError(`There is no Link ${id}.`);
    this.file.change(this.actor, `Removed Link ${id}`, (w) => w.delete("links", id));
  }

  // ---- writing: Stacks

  createStack(name: string, who: (string | number)[]): Stack {
    const picked = this.findMany(who);
    if (!name.trim()) throw new BoardError("A Stack needs a name.");
    if (picked.length < 2) throw new BoardError("A Stack needs at least two Images.");
    if (this.stacks().some((s) => s.name.toLowerCase() === name.trim().toLowerCase())) throw new BoardError(`There is already a Stack called "${name}".`);
    const taken = picked.find((i) => i.stackId !== null);
    if (taken) throw new BoardError(`"${taken.caption || taken.id}" is already in a Stack. Take it out first: wallmap stack remove`);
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
    if (taken) throw new BoardError(`"${taken.caption || taken.id}" is already in a Stack.`);
    this.file.change(this.actor, `Added ${picked.length} Image${picked.length === 1 ? "" : "s"} to Stack "${s.name}"`, (w) => {
      for (const i of picked) w.update("images", i.id, { stack_id: s.id });
    });
    return this.stack(s.id);
  }

  /** Takes Images out of their Stacks; a Stack left with fewer than two Images is dissolved. */
  removeFromStack(who: (string | number)[]): void {
    const picked = this.findMany(who).filter((i) => i.stackId !== null);
    if (picked.length === 0) throw new BoardError("None of those Images is in a Stack.");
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
    if (i.stackId !== s.id) throw new BoardError(`"${i.caption}" is not in Stack "${s.name}".`);
    this.file.change(this.actor, `Put "${i.caption || i.id}" on top of Stack "${s.name}"`, (w) => w.update("stacks", s.id, { top_id: i.id }));
    return this.stack(s.id);
  }

  renameStack(stack: string | number, name: string): Stack {
    const s = this.stack(stack);
    if (!name.trim()) throw new BoardError("A Stack needs a name.");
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

  // ---- Board

  rename(name: string): void {
    if (!name.trim()) throw new BoardError("A Board needs a name.");
    this.file.change(this.actor, `Renamed the Board to "${name.trim()}"`, (w) => {
      const row = this.file.one<{ id: number }>("SELECT id FROM meta WHERE key = 'name'");
      if (row) w.update("meta", row.id, { value: name.trim() });
      else w.insert("meta", { key: "name", value: name.trim() });
    });
  }

  /** The Board's settings: what is stored, else the defaults. */
  settings(): BoardSettings {
    const out: Record<string, SettingValue> = { ...defaults(BOARD), name: this.name };
    for (const key of Object.keys(BOARD)) {
      if (key === "name") continue;
      const raw = this.file.meta(`s_${key}`);
      if (raw === undefined) continue;
      try {
        out[key] = checkValue(BOARD, key, JSON.parse(raw));
      } catch {
        // a stored value that no longer fits means the default
      }
    }
    return out as unknown as BoardSettings;
  }

  /** Changes some Board settings as ONE Change (values checked first, all or none). An AI may call this; personal settings are refused. */
  setSettings(patch: Record<string, unknown>): BoardSettings {
    const checked: Record<string, SettingValue> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (isPersonalKey(key)) throw new BoardError(`"${key}" is a personal setting. Only the person using Wallmap can change it (Settings in the page, or wallmap settings --personal).`);
      try {
        checked[key] = checkValue(BOARD, key, value);
      } catch (error) {
        if (error instanceof SettingsError) throw new BoardError(error.message);
        throw error;
      }
    }
    if (checked.name !== undefined && !String(checked.name).trim()) throw new BoardError("A Board needs a name.");
    const keys = Object.keys(checked);
    if (keys.length === 0) throw new BoardError("Give at least one setting.");
    const now = this.settings();
    const changed = keys.filter((k) => (now as unknown as Record<string, SettingValue>)[k] !== checked[k]);
    if (changed.length === 0) return now;
    this.file.change(this.actor, `Changed Board settings: ${changed.join(", ")}`, (w) => {
      for (const key of changed) this.putMeta(w, key === "name" ? "name" : `s_${key}`, key === "name" ? String(checked[key]) : JSON.stringify(checked[key]));
    });
    return this.settings();
  }

  /** Puts the Board's settings back to the defaults, as one Change (the name stays). */
  resetSettings(): BoardSettings {
    const rows = this.file.all<{ id: number }>("SELECT id FROM meta WHERE key LIKE 's\\_%' ESCAPE '\\'");
    this.file.change(this.actor, "Put the Board's settings back to the defaults", (w) => {
      for (const r of rows) w.delete("meta", r.id);
    });
    return this.settings();
  }

  private putMeta(w: import("./store/boardFile.js").Writer, key: string, value: string): void {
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
      if (error instanceof Error && error.constructor.name === "HistoryError") throw new BoardError(error.message);
      throw error;
    }
  }
}

export { BoardFileError };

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
