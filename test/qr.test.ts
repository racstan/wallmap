import jsQRModule from "jsqr";
// jsqr is CommonJS: under NodeNext its default import is the module object, at run time the function
const jsQR = ((jsQRModule as unknown as { default?: typeof jsQRModule }).default ?? jsQRModule) as unknown as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
import { describe, expect, it } from "vitest";
import { qrMatrix, qrSvg } from "../src/ui/qr.js";

/** Draws the matrix at `scale` pixels a module with a quiet zone, as RGBA, the way a camera would see it. */
function raster(m: boolean[][], scale = 4, quiet = 4) {
  const side = (m.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < m.length; y++)
    for (let x = 0; x < m.length; x++)
      if (m[y]![x])
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const o = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4;
            data[o] = data[o + 1] = data[o + 2] = 0;
          }
  return { data, side };
}
const decode = (text: string, ecc: "L" | "M") => {
  const { data, side } = raster(qrMatrix(text, ecc));
  return jsQR(data, side, side)?.data;
};

describe("qr encoder", () => {
  const texts = ["hi", "http://192.168.1.23:28912/pair#ABCDEFGH", "Wallmap ".repeat(19) + "end", "x".repeat(130), "naïve café ✓"];
  for (const ecc of ["L", "M"] as const)
    for (const t of texts)
      it(`decodes ${t.length} characters at ${ecc}`, () => {
        expect(decode(t, ecc)).toBe(t);
      });

  it("grows with the text and refuses what does not fit", () => {
    expect(qrMatrix("a")).toHaveLength(21);
    expect(qrMatrix("a".repeat(150)).length).toBeGreaterThan(41);
    expect(() => qrMatrix("a".repeat(400))).toThrow(/too long/);
  });

  it("draws one path", () => {
    const svg = qrSvg(qrMatrix("hello"), { quietZone: 4 });
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('viewBox="0 0 29 29"');
  });
});
