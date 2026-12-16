// The settings the page reads (the Settings sheet and the page's start-up fill them in). Plain mutable
// data: main.ts sets it, draw.ts and the panels read it. The table they come from is src/settings/spec.ts.
export interface PersonalPrefs {
  theme: "auto" | "light" | "dark";
  colourBlindPalette: boolean;
  animation: "system" | "full" | "reduced" | "off";
  showCaptions: "always" | "hover" | "never";
  showLinkLabels: boolean;
  newImageSize: "small" | "medium" | "large";
  movingImages: "loop" | "once" | "paused";
  zoomOnOpen: "fit" | "last";
  wallsFolder: string;
}

export interface WallPrefs {
  name: string;
  description: string;
  placeholderPalette: string;
  drawLinks: boolean;
}

export const prefs: { personal: PersonalPrefs; wall: WallPrefs } = {
  personal: { theme: "auto", colourBlindPalette: false, animation: "system", showCaptions: "always", showLinkLabels: true, newImageSize: "medium", movingImages: "loop", zoomOnOpen: "fit", wallsFolder: "" },
  wall: { name: "", description: "", placeholderPalette: "auto", drawLinks: true },
};

/** The size of a new Placeholder Image, from the personal setting. */
export const NEW_SIZES: Record<string, [number, number]> = { small: [160, 96], medium: [200, 120], large: [280, 168] };
export const newImageSize = (): [number, number] => NEW_SIZES[prefs.personal.newImageSize] ?? [200, 120];

/** Whether motion (gliding camera, sliding panel) is on: off for "reduced" and "off", or when the computer asks for less. */
export function motionOn(): boolean {
  const a = prefs.personal.animation;
  if (a === "full") return true;
  if (a === "reduced" || a === "off") return false;
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** One value remembered in localStorage (open/closed panels and the like); never throws. */
export const remember = {
  get(key: string, fallback: string): string {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // not remembered
    }
  },
};
