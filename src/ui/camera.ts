// The view's position: which part of the world is on screen. Pure maths, no DOM.
// screen = (world - origin) * scale, where origin is the world point at the canvas's top-left.
export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const toWorld = (c: Camera, sx: number, sy: number): [number, number] => [sx / c.scale + c.x, sy / c.scale + c.y];
export const toScreen = (c: Camera, wx: number, wy: number): [number, number] => [(wx - c.x) * c.scale, (wy - c.y) * c.scale];

/** The world rectangle on screen, grown by a margin in screen pixels. */
export function visibleRect(c: Camera, width: number, height: number, margin = 0): Rect {
  return { minX: c.x - margin / c.scale, minY: c.y - margin / c.scale, maxX: c.x + (width + margin) / c.scale, maxY: c.y + (height + margin) / c.scale };
}

export function pan(c: Camera, dx: number, dy: number): Camera {
  return { x: c.x - dx / c.scale, y: c.y - dy / c.scale, scale: c.scale };
}

/** Zooms by `factor`, keeping the world point under (sx, sy) where it is. */
export function zoomAt(c: Camera, sx: number, sy: number, factor: number, min: number, max: number): Camera {
  const scale = Math.min(max, Math.max(min, c.scale * factor));
  const [wx, wy] = toWorld(c, sx, sy);
  return { x: wx - sx / scale, y: wy - sy / scale, scale };
}

/** A camera that shows `bounds` whole, centred, with `pad` screen pixels around it. */
export function fit(bounds: Rect, width: number, height: number, pad = 48, maxScale = 1): Camera {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(maxScale, Math.max(1e-6, Math.min((width - 2 * pad) / w, (height - 2 * pad) / h)));
  return { x: (bounds.minX + bounds.maxX) / 2 - width / 2 / scale, y: (bounds.minY + bounds.maxY) / 2 - height / 2 / scale, scale };
}

/** A camera between two (used for eased moves); scale is interpolated on a log scale so zooms feel even. */
export function lerp(a: Camera, b: Camera, t: number, width: number, height: number): Camera {
  const scale = Math.exp(Math.log(a.scale) * (1 - t) + Math.log(b.scale) * t);
  const ax = a.x + width / 2 / a.scale;
  const ay = a.y + height / 2 / a.scale;
  const bx = b.x + width / 2 / b.scale;
  const by = b.y + height / 2 / b.scale;
  const cx = ax + (bx - ax) * t;
  const cy = ay + (by - ay) * t;
  return { x: cx - width / 2 / scale, y: cy - height / 2 / scale, scale };
}
