// Placeholder Image colours: an automatic one from the Caption, or a colour the user chose.
export const TILE_COLOURS = ["#C9B58A", "#9DB4A0", "#9FB1CE", "#C99A9A", "#B8A5C9", "#C9A77C", "#8FBFC0", "#BDBF8A"];

export function autoColour(caption: string): string {
  let h = 0;
  for (let i = 0; i < caption.length; i++) h = (h * 31 + caption.charCodeAt(i)) >>> 0;
  return TILE_COLOURS[h % TILE_COLOURS.length]!;
}

const NAMES: Record<string, string> = {
  red: "#C0504D", orange: "#D98A3D", yellow: "#D9C24A", green: "#5E9E6B", teal: "#3E9C9A", blue: "#4B7CB8",
  purple: "#8E63B5", pink: "#CC6E91", brown: "#8A6B4B", grey: "#8A8A8A", gray: "#8A8A8A", gold: "#A5792A", black: "#2B2B33", white: "#F2F0EA",
};

/** A colour name or #rgb/#rrggbb, as #rrggbb; null when it is neither. */
export function parseColour(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (NAMES[t]) return NAMES[t]!;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t);
  if (!m) return null;
  const h = m[1]!;
  return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toUpperCase() : `#${h}`.toUpperCase();
}

/** Whether dark text reads better on this colour. */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
}
