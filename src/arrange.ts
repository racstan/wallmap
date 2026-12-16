// Arrange: pure layout maths. Takes boxes (x, y = top-left) and a pattern, returns where each box goes.
// No Wall in here; Wall.arrange turns the answer into one Change.

export const PATTERNS = ["grid", "rectangle", "row", "column", "circle", "triangle"] as const;
export type Pattern = (typeof PATTERNS)[number];

export const DEFAULT_GAP = 40;

export interface Box {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Spot {
  id: number;
  x: number;
  y: number;
}

/** Reading order: rows top to bottom (boxes whose centres are within half a height share a row), then left to right. */
export function readingOrder(boxes: Box[]): Box[] {
  const byY = [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.id - b.id);
  const bands: Box[][] = [];
  let bandCy = 0;
  for (const b of byY) {
    const cy = b.y + b.h / 2;
    const band = bands[bands.length - 1];
    if (band && cy - bandCy <= Math.min(b.h, band[0]!.h) / 2) band.push(b);
    else {
      bands.push([b]);
      bandCy = cy;
    }
  }
  return bands.flatMap((band) => band.sort((a, b) => a.x - b.x || a.id - b.id));
}

type Placed = { box: Box; cx: number; cy: number };

/** Boxes in a grid of `cols` columns: each column as wide as its widest box, each row as tall as its tallest, boxes centred in their cell. */
function gridCentres(ordered: Box[], cols: number, gap: number): { placed: Placed[]; width: number; height: number } {
  const rows = Math.ceil(ordered.length / cols);
  const colW = Array.from({ length: cols }, () => 0);
  const rowH = Array.from({ length: rows }, () => 0);
  ordered.forEach((b, n) => {
    colW[n % cols] = Math.max(colW[n % cols]!, b.w);
    rowH[Math.floor(n / cols)] = Math.max(rowH[Math.floor(n / cols)]!, b.h);
  });
  const colX: number[] = [];
  let x = 0;
  for (const w of colW) {
    colX.push(x);
    x += w + gap;
  }
  const rowY: number[] = [];
  let y = 0;
  for (const h of rowH) {
    rowY.push(y);
    y += h + gap;
  }
  const placed = ordered.map((box, n) => ({ box, cx: colX[n % cols]! + colW[n % cols]! / 2, cy: rowY[Math.floor(n / cols)]! + rowH[Math.floor(n / cols)]! / 2 }));
  return { placed, width: x - gap, height: y - gap };
}

function rectangleCols(ordered: Box[], gap: number): number {
  let best = 1;
  let bestScore = Infinity;
  for (let cols = 1; cols <= ordered.length; cols++) {
    const { width, height } = gridCentres(ordered, cols, gap);
    const score = Math.abs(Math.log(Math.max(width, 1) / Math.max(height, 1) / (16 / 9)));
    if (score < bestScore - 1e-9) {
      best = cols;
      bestScore = score;
    }
  }
  return best;
}

function triangleCentres(ordered: Box[], gap: number): Placed[] {
  const rows: Box[][] = [];
  for (let i = 0, size = 1; i < ordered.length; i += size, size++) rows.push(ordered.slice(i, i + size));
  const widths = rows.map((r) => r.reduce((s, b) => s + b.w, 0) + gap * (r.length - 1));
  const widest = Math.max(...widths);
  const out: Placed[] = [];
  let y = 0;
  rows.forEach((r, n) => {
    const h = Math.max(...r.map((b) => b.h));
    let x = (widest - widths[n]!) / 2;
    for (const box of r) {
      out.push({ box, cx: x + box.w / 2, cy: y + h / 2 });
      x += box.w + gap;
    }
    y += h + gap;
  });
  return out;
}

function circleCentres(ordered: Box[], gap: number): Placed[] {
  const n = ordered.length;
  if (n === 1) return [{ box: ordered[0]!, cx: 0, cy: 0 }];
  // neighbours' circumscribed circles must not touch: chord >= longest diagonal + gap
  const diagonal = Math.max(...ordered.map((b) => Math.hypot(b.w, b.h)));
  const radius = (diagonal + gap) / (2 * Math.sin(Math.PI / n));
  return ordered.map((box, k) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * k) / n;
    return { box, cx: radius * Math.cos(angle), cy: radius * Math.sin(angle) };
  });
}

/** Where each box goes so the group forms the pattern, with `gap` between neighbours, around the group's old centre. */
export function arrange(boxes: Box[], pattern: Pattern, gap: number = DEFAULT_GAP): Spot[] {
  if (boxes.length === 0) return [];
  if (!(gap >= 0) || !Number.isFinite(gap)) throw new Error("The gap must be zero or more.");
  const ordered = readingOrder(boxes);
  const n = ordered.length;
  let placed: Placed[];
  switch (pattern) {
    case "grid":
      placed = gridCentres(ordered, Math.ceil(Math.sqrt(n)), gap).placed;
      break;
    case "rectangle":
      placed = gridCentres(ordered, rectangleCols(ordered, gap), gap).placed;
      break;
    case "row":
      placed = gridCentres(ordered, n, gap).placed;
      break;
    case "column":
      placed = gridCentres(ordered, 1, gap).placed;
      break;
    case "circle":
      placed = circleCentres(ordered, gap);
      break;
    case "triangle":
      placed = triangleCentres(ordered, gap);
      break;
    default:
      throw new Error(`Unknown pattern "${String(pattern)}".`);
  }
  const extent = (list: { x0: number; y0: number; x1: number; y1: number }[]) => ({
    cx: (Math.min(...list.map((r) => r.x0)) + Math.max(...list.map((r) => r.x1))) / 2,
    cy: (Math.min(...list.map((r) => r.y0)) + Math.max(...list.map((r) => r.y1))) / 2,
  });
  const before = extent(boxes.map((b) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h })));
  const after = extent(placed.map((p) => ({ x0: p.cx - p.box.w / 2, y0: p.cy - p.box.h / 2, x1: p.cx + p.box.w / 2, y1: p.cy + p.box.h / 2 })));
  return placed.map((p) => ({ id: p.box.id, x: p.cx - p.box.w / 2 + before.cx - after.cx, y: p.cy - p.box.h / 2 + before.cy - after.cy }));
}
