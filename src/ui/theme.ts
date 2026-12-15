// Colours from DESIGN.md (Lineage's look): ivory paper and ink by day, blue-black by night, and a
// colour-blind-safe set that swaps the colour roles. Pure data; main.ts puts them on the page as CSS variables.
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
  /** The Link colour (Lineage's gold line). */
  gold: string;
  goldWash: string;
  success: string;
  warning: string;
  danger: string;
}

export const LIGHT: Palette = {
  background: "#FAF7F0", canvas: "#F6F2E9", surface: "#FFFDF8", surface2: "#F0EBDF", border: "#E4DDCE", borderStrong: "#D5CCB8",
  text: "#16192B", muted: "#5B5C6B", primary: "#1F2A4A", onPrimary: "#FAF7F0", ring: "#3C5A99", gold: "#A5792A", goldWash: "#F3E8CB",
  success: "#2F6F52", warning: "#9A5B10", danger: "#B02F2F",
};

export const DARK: Palette = {
  background: "#12141C", canvas: "#0E1017", surface: "#181B25", surface2: "#222633", border: "#2A2E3C", borderStrong: "#363B4D",
  text: "#F4EFE3", muted: "#A5A69F", primary: "#C9D3EE", onPrimary: "#12141C", ring: "#7B97D6", gold: "#DDB867", goldWash: "#2D2616",
  success: "#6BBF98", warning: "#E3A94A", danger: "#E27676",
};

/** DESIGN.md's colour-blind-safe roles: blue and orange are the only two hue signals; no red/green pairs. */
export function colourBlindSafe(p: Palette, dark: boolean): Palette {
  return dark
    ? { ...p, gold: "#F0C24B", warning: "#E69F00", danger: "#F0A0A0", success: "#56B4E9" }
    : { ...p, gold: "#9A6B00", warning: "#B25A00", danger: "#7A1F1F", success: "#1F5F7A" };
}

export type ThemeChoice = "auto" | "light" | "dark";

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): "light" | "dark" {
  return choice === "auto" ? (prefersDark ? "dark" : "light") : choice;
}

/** Placeholder Image tiles for the colour-blind-safe look (Okabe and Ito, lightened so a Caption reads on them). */
export const CB_TILES = ["#E9C46A", "#8CC4EA", "#F2A66B", "#C9D6DF", "#D8B4D0", "#9FD3C2", "#F0E2A0", "#B5B5B5"];
