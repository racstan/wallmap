// Colours from DESIGN.md (Lineage's look, read as Wallmap's): light ivory paper and the blue-black dark.
export interface Palette {
  background: string;
  canvas: string;
  surface: string;
  surface2: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  primary: string;
  onPrimary: string;
  ring: string;
  /** The Link colour. */
  gold: string;
  goldWash: string;
  danger: string;
}

export const LIGHT: Palette = {
  background: "#FAF7F0", canvas: "#F6F2E9", surface: "#FFFDF8", surface2: "#F0EBDF", border: "#E4DDCE", borderStrong: "#D5CCB8",
  text: "#16192B", muted: "#5B5C6B", primary: "#1F2A4A", onPrimary: "#FAF7F0", ring: "#3C5A99", gold: "#A5792A", goldWash: "#F3E8CB", danger: "#B02F2F",
};

export const DARK: Palette = {
  background: "#12141C", canvas: "#0E1017", surface: "#181B25", surface2: "#222633", border: "#2A2E3C", borderStrong: "#363B4D",
  text: "#F4EFE3", muted: "#A5A69F", primary: "#C9D3EE", onPrimary: "#12141C", ring: "#7B97D6", gold: "#DDB867", goldWash: "#2D2616", danger: "#E27676",
};

export const paletteFor = (dark: boolean): Palette => (dark ? DARK : LIGHT);
