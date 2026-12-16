// Pure geometry for the Wall view: what the pointer is over, where Links meet Images. No DOM.
import type { Camera } from "./camera.js";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneImage extends Box {
  id: number;
  caption: string;
  /** The longer text. Only the side panel and the search use it; the Wall draws the Caption. */
  description: string;
  z: number;
  color: string | null;
  stackId: number | null;
  pictureId: number | null;
  pw: number;
  ph: number;
  /** An animated GIF or WebP, a video, or a still (or no picture). */
  moving: "animated" | "video" | null;
}
export interface SceneLink {
  id: number;
  from: number;
  to: number;
  label: string;
  color: string | null;
}
export interface SceneStack {
  id: number;
  name: string;
  top: number | null;
  fanned: boolean;
  members: number[];
}
export interface SceneData {
  name: string;
  changeId: number;
  images: SceneImage[];
  links: SceneLink[];
  stacks: SceneStack[];
  canUndo: boolean;
  canRedo: boolean;
  key: number;
  path: string;
}

/** Images a gathered Stack hides: every member except the top one. */
export function hiddenImages(scene: Pick<SceneData, "stacks">): Set<number> {
  const hidden = new Set<number>();
  for (const s of scene.stacks) if (!s.fanned) for (const m of s.members) if (m !== s.top) hidden.add(m);
  return hidden;
}

/** The Image whose place stands for another on screen: a hidden Stack member shows as its Stack's top. */
export function shownAs(scene: SceneData, byId: Map<number, SceneImage>, id: number): SceneImage | undefined {
  const i = byId.get(id);
  if (!i) return undefined;
  if (i.stackId === null) return i;
  const s = scene.stacks.find((x) => x.id === i.stackId);
  return s && !s.fanned && s.top !== null ? (byId.get(s.top) ?? i) : i;
}

export const inBox = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** The Caption of a picture Image sits under it; hit-testing counts that strip too, so it can be clicked. */
export const CAPTION_STRIP = 26;

/** The topmost shown Image under a world point (images must be in z order). */
export function hitImage(images: SceneImage[], hidden: Set<number>, x: number, y: number): SceneImage | undefined {
  for (let n = images.length - 1; n >= 0; n--) {
    const i = images[n]!;
    if (hidden.has(i.id)) continue;
    if (inBox(i, x, y) || (i.pictureId !== null && inBox({ x: i.x, y: i.y + i.h, w: i.w, h: CAPTION_STRIP }, x, y))) return i;
  }
  return undefined;
}

export type Corner = "nw" | "ne" | "se" | "sw";
export const CORNERS: Corner[] = ["nw", "ne", "se", "sw"];

export const cornerPoint = (b: Box, c: Corner): [number, number] => [c === "nw" || c === "sw" ? b.x : b.x + b.w, c === "nw" || c === "ne" ? b.y : b.y + b.h];
export const oppositeCorner = (c: Corner): Corner => ({ nw: "se", ne: "sw", se: "nw", sw: "ne" })[c] as Corner;

/** Which corner handle (within `reach` world units) is under the point. */
export function hitCorner(b: Box, x: number, y: number, reach: number): Corner | undefined {
  return CORNERS.find((c) => {
    const [cx, cy] = cornerPoint(b, c);
    return Math.abs(x - cx) <= reach && Math.abs(y - cy) <= reach;
  });
}

export type Side = "n" | "e" | "s" | "w";
export const SIDES: Side[] = ["n", "e", "s", "w"];
export const sidePoint = (b: Box, s: Side): [number, number] => (s === "n" ? [b.x + b.w / 2, b.y] : s === "s" ? [b.x + b.w / 2, b.y + b.h] : s === "w" ? [b.x, b.y + b.h / 2] : [b.x + b.w, b.y + b.h / 2]);

/** Which Link handle (the middle of an edge) is under the point. */
export function hitSide(b: Box, x: number, y: number, reach: number): Side | undefined {
  return SIDES.find((s) => {
    const [sx, sy] = sidePoint(b, s);
    return Math.hypot(x - sx, y - sy) <= reach;
  });
}

/** The new box when a corner is dragged to (x, y); the opposite corner stays. Aspect ratio kept unless `free`. */
export function resizeBox(orig: Box, corner: Corner, x: number, y: number, free: boolean, min: number): Box {
  const [ax, ay] = cornerPoint(orig, oppositeCorner(corner));
  const sx = corner === "nw" || corner === "sw" ? -1 : 1;
  const sy = corner === "nw" || corner === "ne" ? -1 : 1;
  let w = Math.max(min, (x - ax) * sx);
  let h = Math.max(min, (y - ay) * sy);
  if (!free) {
    const ratio = orig.w / orig.h;
    if (w / h > ratio) h = w / ratio;
    else w = h * ratio;
    if (h < min) {
      h = min;
      w = h * ratio;
    }
    if (w < min) {
      w = min;
      h = w / ratio;
    }
  }
  return { x: sx < 0 ? ax - w : ax, y: sy < 0 ? ay - h : ay, w, h };
}

/** Where the line from a box's centre toward a point leaves the box. */
export function edgePoint(b: Box, toward: [number, number]): [number, number] {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = toward[0] - cx;
  const dy = toward[1] - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const t = Math.min(dx === 0 ? Infinity : b.w / 2 / Math.abs(dx), dy === 0 ? Infinity : b.h / 2 / Math.abs(dy));
  return [cx + dx * t, cy + dy * t];
}

export const centre = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];

export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function boundsOf(boxes: Box[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (boxes.length === 0) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.x)),
    minY: Math.min(...boxes.map((b) => b.y)),
    maxX: Math.max(...boxes.map((b) => b.x + b.w)),
    maxY: Math.max(...boxes.map((b) => b.y + b.h + CAPTION_STRIP)),
  };
}

export type { Camera };
