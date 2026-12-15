// Draws the Board on a Canvas 2D context, with level of detail: far away an Image is a plain tile,
// closer it gets its picture, closer still its Caption. Only what is on screen is drawn.
import { autoColour, isLight } from "../model/colour.js";
import type { Camera } from "./camera.js";
import { visibleRect } from "./camera.js";
import { CAPTION_STRIP, CORNERS, SIDES, cornerPoint, edgePoint, centre, hiddenImages, overlaps, shownAs, sidePoint, type Box, type SceneData, type SceneImage } from "./geometry.js";
import type { Palette } from "./theme.js";

export interface View {
  scene: SceneData;
  byId: Map<number, SceneImage>;
  camera: Camera;
  selection: Set<number>;
  selectedLink: number | null;
  hover: number | null;
  linkDrag: { from: number; x: number; y: number; over: number | null } | null;
  marquee: Box | null;
  palette: Palette;
  /** The picture to draw for a picture id, or undefined while it loads. */
  picture: (id: number) => CanvasImageSource | undefined;
  width: number;
  height: number;
  dpr: number;
}

const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = "Figtree, system-ui, sans-serif";

export function draw(ctx: CanvasRenderingContext2D, v: View): void {
  const { camera: c, palette: p } = v;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = p.canvas;
  ctx.fillRect(0, 0, v.width * v.dpr, v.height * v.dpr);
  const k = v.dpr * c.scale;
  ctx.setTransform(k, 0, 0, k, -c.x * k, -c.y * k);
  const px = 1 / c.scale; // one screen pixel in world units
  const view = visibleRect(c, v.width, v.height, 40);
  const viewBox: Box = { x: view.minX, y: view.minY, w: view.maxX - view.minX, h: view.maxY - view.minY };
  const hidden = hiddenImages(v.scene);

  // fanned Stacks: a dashed frame and the Stack's name
  for (const s of v.scene.stacks) {
    if (!s.fanned) continue;
    const m = s.members.map((id) => v.byId.get(id)).filter((i): i is SceneImage => !!i);
    if (m.length === 0) continue;
    const x = Math.min(...m.map((i) => i.x)) - 10 * px * 2;
    const y = Math.min(...m.map((i) => i.y)) - 26 * px;
    const w = Math.max(...m.map((i) => i.x + i.w)) + 10 * px * 2 - x;
    const h = Math.max(...m.map((i) => i.y + i.h)) + CAPTION_STRIP + 8 * px - y;
    if (!overlaps({ x, y, w, h }, viewBox)) continue;
    ctx.save();
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.lineWidth = px;
    ctx.strokeStyle = p.borderStrong;
    roundRect(ctx, x, y, w, h, 14 * px);
    ctx.stroke();
    ctx.restore();
    if (c.scale > 0.12) {
      ctx.font = `600 ${14 * px}px ${SANS}`;
      ctx.fillStyle = p.muted;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(`${s.name}  (${m.length})`, x + 10 * px, y + 17 * px);
    }
  }

  drawLinks(ctx, v, hidden, viewBox, px);

  for (const i of v.scene.images) {
    if (hidden.has(i.id)) continue;
    const pad = i.pictureId !== null ? CAPTION_STRIP : 0;
    if (!overlaps({ x: i.x - 20, y: i.y - 20, w: i.w + 40, h: i.h + pad + 40 }, viewBox)) continue;
    const stack = i.stackId !== null ? v.scene.stacks.find((s) => s.id === i.stackId) : undefined;
    if (stack && !stack.fanned && stack.members.length > 1) drawPile(ctx, i, Math.min(2, stack.members.length - 1), p, px);
    drawImage(ctx, v, i, px, stack && !stack.fanned ? stack : undefined);
  }

  // selection
  for (const id of v.selection) {
    const i = v.byId.get(id);
    if (!i || hidden.has(id)) continue;
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = 2 * px;
    roundRect(ctx, i.x - 2 * px, i.y - 2 * px, i.w + 4 * px, i.h + 4 * px, radius(i, px) + 2 * px);
    ctx.stroke();
  }
  const single = v.selection.size === 1 ? v.byId.get([...v.selection][0]!) : undefined;
  const handled = v.linkDrag ? v.byId.get(v.linkDrag.from) : (single ?? (v.hover !== null ? v.byId.get(v.hover) : undefined));
  if (handled && !hidden.has(handled.id) && c.scale > 0.15) {
    ctx.fillStyle = p.surface;
    ctx.strokeStyle = p.gold;
    ctx.lineWidth = 1.5 * px;
    for (const s of SIDES) {
      const [hx, hy] = sidePoint(handled, s);
      ctx.beginPath();
      ctx.arc(hx, hy, 5 * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (single && !hidden.has(single.id) && c.scale > 0.15 && !v.linkDrag) {
    ctx.fillStyle = p.surface;
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = 1.5 * px;
    for (const corner of CORNERS) {
      const [hx, hy] = cornerPoint(single, corner);
      ctx.beginPath();
      ctx.rect(hx - 4.5 * px, hy - 4.5 * px, 9 * px, 9 * px);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (v.linkDrag) {
    const from = v.byId.get(v.linkDrag.from);
    if (from) {
      const target = v.linkDrag.over !== null ? v.byId.get(v.linkDrag.over) : undefined;
      const aim: [number, number] = target ? centre(target) : [v.linkDrag.x, v.linkDrag.y];
      const a = edgePoint(from, aim);
      const b: [number, number] = target ? edgePoint(target, centre(from)) : aim;
      ctx.strokeStyle = p.gold;
      ctx.lineWidth = 2 * px;
      ctx.setLineDash([6 * px, 4 * px]);
      line(ctx, a, b);
      ctx.setLineDash([]);
      arrowHead(ctx, a, b, 11 * px, p.gold);
      if (target) {
        ctx.strokeStyle = p.gold;
        roundRect(ctx, target.x - 4 * px, target.y - 4 * px, target.w + 8 * px, target.h + 8 * px, radius(target, px) + 4 * px);
        ctx.stroke();
      }
    }
  }
  if (v.marquee) {
    const m = v.marquee;
    ctx.fillStyle = `${p.ring}22`;
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = px;
    ctx.fillRect(m.x, m.y, m.w, m.h);
    ctx.strokeRect(m.x, m.y, m.w, m.h);
  }
}

const radius = (i: Box, px: number) => Math.min(14, i.w / 6, i.h / 6) || 2 * px;

function drawLinks(ctx: CanvasRenderingContext2D, v: View, hidden: Set<number>, viewBox: Box, px: number): void {
  const p = v.palette;
  const pairs = new Set(v.scene.links.map((l) => `${l.from}>${l.to}`));
  for (const l of v.scene.links) {
    const a = shownAs(v.scene, v.byId, l.from);
    const b = shownAs(v.scene, v.byId, l.to);
    if (!a || !b || a.id === b.id) continue;
    let start = edgePoint(a, centre(b));
    let end = edgePoint(b, centre(a));
    if (pairs.has(`${l.to}>${l.from}`)) {
      // two Links between the same Images run side by side
      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const len = Math.hypot(dx, dy) || 1;
      const off = 7 * px;
      start = [start[0] - (dy / len) * off, start[1] + (dx / len) * off];
      end = [end[0] - (dy / len) * off, end[1] + (dx / len) * off];
    }
    const box: Box = { x: Math.min(start[0], end[0]), y: Math.min(start[1], end[1]), w: Math.abs(end[0] - start[0]), h: Math.abs(end[1] - start[1]) };
    if (!overlaps({ x: box.x - 30, y: box.y - 30, w: box.w + 60, h: box.h + 60 }, viewBox)) continue;
    const colour = l.color ?? p.gold;
    const chosen = v.selectedLink === l.id;
    ctx.strokeStyle = colour;
    ctx.lineWidth = (chosen ? 3.2 : 2) * px;
    line(ctx, start, end);
    if (v.camera.scale > 0.08) arrowHead(ctx, start, end, 11 * px, colour);
    if (l.label && v.camera.scale > 0.3) {
      const mid: [number, number] = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
      ctx.font = `600 ${14 * px}px ${SERIF}`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      const w = ctx.measureText(l.label).width + 16 * px;
      ctx.fillStyle = p.surface;
      ctx.strokeStyle = colour;
      ctx.lineWidth = px;
      roundRect(ctx, mid[0] - w / 2, mid[1] - 10 * px, w, 20 * px, 10 * px);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = l.color ?? p.gold;
      ctx.fillText(l.label, mid[0], mid[1] + px * 0.5);
      ctx.textAlign = "start";
    }
  }
  void hidden;
}

/** The ghost edges of a gathered Stack behind its top Image. */
function drawPile(ctx: CanvasRenderingContext2D, i: SceneImage, behind: number, p: Palette, px: number): void {
  for (let n = behind; n >= 1; n--) {
    const o = n * 7 * px;
    ctx.fillStyle = p.surface2;
    ctx.strokeStyle = p.borderStrong;
    ctx.lineWidth = px;
    roundRect(ctx, i.x + o, i.y + o, i.w, i.h, radius(i, px));
    ctx.fill();
    ctx.stroke();
  }
}

function drawImage(ctx: CanvasRenderingContext2D, v: View, i: SceneImage, px: number, stack?: { name: string; members: number[] }): void {
  const p = v.palette;
  const screenW = i.w * v.camera.scale;
  const screenH = i.h * v.camera.scale;
  const r = radius(i, px);
  const placeholder = i.pictureId === null;
  const tile = i.color ?? autoColour(i.caption);
  if (Math.max(screenW, screenH) < 3) {
    ctx.fillStyle = placeholder ? tile : p.borderStrong;
    ctx.fillRect(i.x, i.y, Math.max(i.w, 2 * px), Math.max(i.h, 2 * px));
    return;
  }
  ctx.save();
  roundRect(ctx, i.x, i.y, i.w, i.h, r);
  ctx.fillStyle = placeholder ? tile : p.surface;
  ctx.fill();
  if (!placeholder) {
    const img = screenW > 14 ? v.picture(i.pictureId!) : undefined;
    if (img) {
      ctx.clip();
      // the picture fills the card (cropped, never stretched)
      const sw = i.pw || (img as { width: number }).width;
      const sh = i.ph || (img as { height: number }).height;
      const k = Math.max(i.w / sw, i.h / sh);
      const cw = i.w / k;
      const ch = i.h / k;
      const bw = (img as { width: number }).width;
      const bh = (img as { height: number }).height;
      const sx = ((sw - cw) / 2) * (bw / sw);
      const sy = ((sh - ch) / 2) * (bh / sh);
      ctx.drawImage(img, sx, sy, cw * (bw / sw), ch * (bh / sh), i.x, i.y, i.w, i.h);
    } else {
      ctx.fillStyle = p.surface2;
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.strokeStyle = p.border;
  ctx.lineWidth = px;
  roundRect(ctx, i.x, i.y, i.w, i.h, r);
  ctx.stroke();

  // the Caption: on the tile for a Placeholder Image, below the card otherwise
  if (!i.caption || screenW < 36) return;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (placeholder) {
    ctx.fillStyle = isLight(tile) ? "#16192B" : "#FAF7F0";
    fitText(ctx, i.caption, i.x + 10, i.y + 8, i.w - 20, i.h - 16, 26, 600);
  } else if (v.camera.scale > 0.22) {
    ctx.fillStyle = p.text;
    ctx.font = `600 ${Math.min(18, CAPTION_STRIP - 6)}px ${SERIF}`;
    ctx.fillText(clip(ctx, i.caption, i.w), i.x + i.w / 2, i.y + i.h + CAPTION_STRIP / 2 - 1);
  }
  if (stack && v.camera.scale > 0.22) {
    const label = `${stack.name}  ×${stack.members.length}`;
    ctx.font = `600 ${11 * px}px ${SANS}`;
    const w = ctx.measureText(label).width + 14 * px;
    ctx.fillStyle = p.primary;
    roundRect(ctx, i.x + i.w - w + 6 * px, i.y - 9 * px, w, 18 * px, 9 * px);
    ctx.fill();
    ctx.fillStyle = p.onPrimary;
    ctx.fillText(label, i.x + i.w - w / 2 + 6 * px, i.y + px * 0.5);
  }
  ctx.textAlign = "start";
}

const fitted = new Map<string, { size: number; lines: string[] } | null>();

/** Wraps text into the box at the largest size (up to `max`) that fits, centred. The fit is remembered: it does not change with zoom. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, max: number, weight: number): void {
  const key = `${text}|${Math.round(w)}|${Math.round(h)}`;
  let fit = fitted.get(key);
  if (fit === undefined) {
    fit = null;
    for (let size = max; size >= 7; size -= 1.5) {
      ctx.font = `${weight} ${size}px ${SERIF}`;
      const lines = wrap(ctx, text, w);
      if (lines.length * size * 1.12 <= h && lines.every((l) => ctx.measureText(l).width <= w)) {
        fit = { size, lines };
        break;
      }
    }
    if (fitted.size > 5000) fitted.clear();
    fitted.set(key, fit);
  }
  if (fit) {
    ctx.font = `${weight} ${fit.size}px ${SERIF}`;
    const lh = fit.size * 1.12;
    fit.lines.forEach((l, n) => ctx.fillText(l, x + w / 2, y + h / 2 - ((fit.lines.length - 1) * lh) / 2 + n * lh));
    return;
  }
  ctx.font = `${weight} 7px ${SERIF}`;
  ctx.fillText(clip(ctx, text, w), x + w / 2, y + h / 2);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, w: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && ctx.measureText(next).width > w) {
        out.push(cur);
        cur = word;
      } else cur = next;
    }
    out.push(cur);
  }
  return out;
}

function clip(ctx: CanvasRenderingContext2D, text: string, w: number): string {
  if (ctx.measureText(text).width <= w) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > w) t = t.slice(0, -1);
  return `${t}…`;
}

function line(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number]): void {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}

function arrowHead(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number], size: number, colour: string): void {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(b[0], b[1]);
  ctx.lineTo(b[0] - size * Math.cos(ang - 0.4), b[1] - size * Math.sin(ang - 0.4));
  ctx.lineTo(b[0] - size * Math.cos(ang + 0.4), b[1] - size * Math.sin(ang + 0.4));
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}
