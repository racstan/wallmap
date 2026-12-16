import { describe, expect, it } from "vitest";
import { arrange, PATTERNS, readingOrder, type Box, type Pattern } from "../src/arrange.js";

const boxes = (n: number): Box[] => Array.from({ length: n }, (_, k) => ({ id: k + 1, x: (k % 4) * 300 + 17, y: Math.floor(k / 4) * 200 + 5, w: 100 + (k % 3) * 40, h: 60 + (k % 2) * 30 }));
const apply = (bs: Box[], p: Pattern, gap?: number): Box[] => {
  const spots = arrange(bs, p, gap);
  return bs.map((b) => ({ ...b, ...spots.find((s) => s.id === b.id)! }));
};
const overlap = (a: Box, b: Box, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const centre = (bs: Box[]) => [(Math.min(...bs.map((b) => b.x)) + Math.max(...bs.map((b) => b.x + b.w))) / 2, (Math.min(...bs.map((b) => b.y)) + Math.max(...bs.map((b) => b.y + b.h))) / 2];

describe("arrange", () => {
  it("handles none and one", () => {
    for (const p of PATTERNS) {
      expect(arrange([], p)).toEqual([]);
      const one = [{ id: 7, x: 33, y: 44, w: 100, h: 50 }];
      const [s] = arrange(one, p);
      expect([s!.id, s!.x, s!.y]).toEqual([7, 33, 44]);
    }
  });

  it.each(PATTERNS)("%s: no overlaps, honours the gap, keeps the centre", (p) => {
    for (const n of [2, 5, 7, 12]) {
      const bs = boxes(n);
      const out = apply(bs, p, 40);
      for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) expect(overlap(out[i]!, out[j]!, p === "circle" ? 0 : 39.999)).toBe(false);
      const [cx, cy] = centre(bs);
      const [nx, ny] = centre(out);
      expect(nx).toBeCloseTo(cx!, 6);
      expect(ny).toBeCloseTo(cy!, 6);
    }
  });

  it("grid: ceil(sqrt n) columns, neighbours exactly one gap apart", () => {
    const bs = Array.from({ length: 5 }, (_, k) => ({ id: k + 1, x: k * 500, y: 0, w: 100, h: 100 }));
    const out = apply(bs, "grid", 20);
    expect(new Set(out.map((b) => b.x)).size).toBe(3);
    expect(new Set(out.map((b) => b.y)).size).toBe(2);
    expect(out[1]!.x - (out[0]!.x + 100)).toBeCloseTo(20);
    expect(out[3]!.y - (out[0]!.y + 100)).toBeCloseTo(20);
  });

  it("rectangle is about 16:9; row and column are one line", () => {
    const bs = Array.from({ length: 12 }, (_, k) => ({ id: k + 1, x: k * 10, y: 0, w: 100, h: 100 }));
    const r = apply(bs, "rectangle", 20);
    const ratio = (Math.max(...r.map((b) => b.x + 100)) - Math.min(...r.map((b) => b.x))) / (Math.max(...r.map((b) => b.y + 100)) - Math.min(...r.map((b) => b.y)));
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(2.4);
    expect(new Set(apply(bs, "row").map((b) => b.y + b.h / 2)).size).toBe(1);
    expect(new Set(apply(bs, "column").map((b) => b.x + b.w / 2)).size).toBe(1);
  });

  it("triangle: rows of 1, 2, 3, each centred", () => {
    const bs = Array.from({ length: 6 }, (_, k) => ({ id: k + 1, x: k * 200, y: 0, w: 100, h: 50 }));
    const out = apply(bs, "triangle", 20);
    const rows = [...new Set(out.map((b) => b.y))].sort((a, b) => a - b).map((y) => out.filter((b) => b.y === y));
    expect(rows.map((r) => r.length)).toEqual([1, 2, 3]);
    const mid = (r: Box[]) => (Math.min(...r.map((b) => b.x)) + Math.max(...r.map((b) => b.x + b.w))) / 2;
    expect(mid(rows[0]!)).toBeCloseTo(mid(rows[2]!));
    expect(mid(rows[1]!)).toBeCloseTo(mid(rows[2]!));
  });

  it("circle: centres are equally far from the middle", () => {
    const out = apply(boxes(6), "circle", 30);
    const [cx, cy] = centre(out);
    const d = out.map((b) => Math.hypot(b.x + b.w / 2 - cx!, b.y + b.h / 2 - cy!));
    d.forEach((v) => expect(v).toBeGreaterThan(0));
    const [first, ...rest] = d;
    expect(Math.max(...rest.map((v) => Math.abs(v - first!)))).toBeLessThan(first! * 0.5);
  });

  it("orders by reading order, tolerating small y differences", () => {
    const bs: Box[] = [
      { id: 1, x: 300, y: 5, w: 100, h: 100 },
      { id: 2, x: 0, y: 0, w: 100, h: 100 },
      { id: 3, x: 150, y: 400, w: 100, h: 100 },
      { id: 4, x: 0, y: 410, w: 100, h: 100 },
    ];
    expect(readingOrder(bs).map((b) => b.id)).toEqual([2, 1, 4, 3]);
    const out = apply(bs, "row", 10);
    expect([...out].sort((a, b) => a.x - b.x).map((b) => b.id)).toEqual([2, 1, 4, 3]);
  });
});
