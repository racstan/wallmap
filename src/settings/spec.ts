// What can be set, in one table: Personal settings (the user, kept in the Wallmap home folder) and
// per-Wall settings (kept in the Wall file as undoable Changes). The sheet, the CLI and the tests all
// read this table, so a setting is described once: its label, a one-line hint, its type, its default.
// (docs/architecture/settings.md)
import { parseColour } from "../model/colour.js";

export interface Choice {
  value: string;
  label: string;
}

export type FieldType =
  | { type: "enum"; choices: Choice[] }
  | { type: "bool" }
  | { type: "text"; multiline?: boolean }
  /** "auto", or one colour (a name or #rrggbb, stored as #RRGGBB). */
  | { type: "palette" };

export type SettingValue = string | boolean;

export interface SettingSpec {
  label: string;
  hint: string;
  field: FieldType;
  default: SettingValue;
  /** The heading the sheet groups it under. */
  group: string;
}

export class SettingsError extends Error {}

export type Specs = Record<string, SettingSpec>;

const yesNo = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : v === "on" || v === "true" || v === "yes" ? true : v === "off" || v === "false" || v === "no" ? false : undefined);

/** Checks a value against its spec (strings from the CLI are read as the type needs) and returns the clean value. */
export function checkValue(specs: Specs, key: string, raw: unknown): SettingValue {
  const spec = specs[key];
  if (!spec) throw new SettingsError(`No setting called "${key}". The settings are: ${Object.keys(specs).join(", ")}.`);
  const f = spec.field;
  switch (f.type) {
    case "bool": {
      const b = yesNo(raw);
      if (b === undefined) throw new SettingsError(`${spec.label} is on or off.`);
      return b;
    }
    case "enum": {
      const v = String(raw);
      if (!f.choices.some((c) => c.value === v)) throw new SettingsError(`${spec.label} is one of: ${f.choices.map((c) => c.value).join(", ")}.`);
      return v;
    }
    case "text": {
      const v = String(raw ?? "").trim();
      if (v.length > 2000) throw new SettingsError(`${spec.label} is too long.`);
      return v;
    }
    case "palette": {
      const v = String(raw ?? "").trim();
      if (v.toLowerCase() === "auto") return "auto";
      const c = parseColour(v);
      if (!c) throw new SettingsError(`${spec.label} is "auto" or a colour (a name such as blue, or #rrggbb).`);
      return c;
    }
  }
}

export function defaults(specs: Specs): Record<string, SettingValue> {
  return Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, s.default]));
}

/** A value as text, for the CLI and for notes. */
export function showValue(v: SettingValue | undefined): string {
  return typeof v === "boolean" ? (v ? "on" : "off") : v === "" || v === undefined ? "(empty)" : String(v);
}

const opts = (...pairs: [string, string][]): Choice[] => pairs.map(([value, label]) => ({ value, label }));

// ---- Personal settings

/** The sizes the "New Image size" setting offers for a new Placeholder Image: width and height. */
export const NEW_IMAGE_SIZES: Record<string, [number, number]> = { small: [160, 96], medium: [200, 120], large: [280, 168] };

export const PERSONAL: Specs = {
  theme: { group: "Look", label: "Theme", hint: "Light, dark, or follow your computer.", field: { type: "enum", choices: opts(["auto", "Follow my computer"], ["light", "Light"], ["dark", "Dark"]) }, default: "auto" },
  colourBlindPalette: { group: "Look", label: "Colour-blind-safe colours", hint: "Links, warnings and the live dot use colours that stay apart for most colour blindness. Meaning never rests on colour alone.", field: { type: "bool" }, default: false },
  animation: { group: "Look", label: "Animation", hint: "Full, reduced (the camera jumps instead of gliding), or off. Follows your computer's reduced-motion setting unless you choose.", field: { type: "enum", choices: opts(["system", "Follow my computer"], ["full", "Full"], ["reduced", "Reduced"], ["off", "Off"]) }, default: "system" },
  showCaptions: { group: "On the Wall", label: "Captions under pictures", hint: "Always shown, only for the Image under the pointer or selected, or never. A Placeholder Image always shows its Caption on its tile.", field: { type: "enum", choices: opts(["always", "Always"], ["hover", "On hover"], ["never", "Never"]) }, default: "always" },
  showLinkLabels: { group: "On the Wall", label: "Show Link labels", hint: "The small pill on a Link that says what it means.", field: { type: "bool" }, default: true },
  newImageSize: { group: "On the Wall", label: "New Placeholder Image size", hint: "How big an Image you add by typing a Caption starts (small 160x96, medium 200x120, large 280x168).", field: { type: "enum", choices: opts(["small", "Small"], ["medium", "Medium"], ["large", "Large"]) }, default: "medium" },
  movingImages: { group: "On the Wall", label: "Moving Images", hint: "Animated GIFs and WebP, and videos (always muted): loop forever, play once and stay on the last frame, or stay paused on the first frame. Separate from Animation; the Play button on an Image overrides this until the page reloads.", field: { type: "enum", choices: opts(["loop", "Loop"], ["once", "Play once"], ["paused", "Paused"]) }, default: "loop" },
  zoomOnOpen: { group: "Opening", label: "Zoom on open", hint: "Show the whole Wall, or return to where you last looked on it.", field: { type: "enum", choices: opts(["fit", "Whole Wall"], ["last", "Last view"]) }, default: "fit" },
  wallsFolder: { group: "Opening", label: "Walls folder", hint: "Where New Wall saves, and where Open looks. Empty means Documents\\Wallmap.", field: { type: "text" }, default: "" },
  shareOnNetwork: { group: "Phone", label: "Share on the home network", hint: "Lets a phone on your home Wi-Fi open this Wallmap after you pair it with a one-time code. Off keeps Wallmap on this computer only. Paired phones are kept when you turn it off.", field: { type: "bool" }, default: false },
};

// ---- per-Wall settings

export const WALL: Specs = {
  name: { group: "The Wall", label: "Name", hint: "What this Wall is called.", field: { type: "text" }, default: "" },
  description: { group: "The Wall", label: "Description", hint: "A few words on what this Wall is for.", field: { type: "text", multiline: true }, default: "" },
  placeholderPalette: { group: "What is drawn", label: "Placeholder Image colours", hint: "Automatic gives each Caption its own soft colour; or give every Placeholder Image one colour (a colour chosen for one Image still wins).", field: { type: "palette" }, default: "auto" },
  drawLinks: { group: "What is drawn", label: "Draw Links", hint: "Off hides the arrows between Images on screen; nothing is deleted.", field: { type: "bool" }, default: true },
};

/** Settings only the user changes (an AI cannot). */
export const isPersonalKey = (key: string): boolean => key in PERSONAL;
