// Personal settings: kept per user (not per Wall) in settings.json in the Wallmap home folder. Only what
// differs from the defaults is written. Never reachable from MCP: an AI cannot change how the user's
// Wallmap looks or behaves (docs/architecture/settings.md).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wallmapHome } from "../home.js";
import { checkValue, defaults, PERSONAL, type SettingValue } from "./spec.js";

export interface PersonalSettings {
  theme: "auto" | "light" | "dark";
  colourBlindPalette: boolean;
  animation: "system" | "full" | "reduced" | "off";
  showCaptions: "always" | "hover" | "never";
  showLinkLabels: boolean;
  newImageSize: "small" | "medium" | "large";
  movingImages: "loop" | "once" | "paused";
  zoomOnOpen: "fit" | "last";
  wallsFolder: string;
  shareOnNetwork: boolean;
}

const file = (env?: NodeJS.ProcessEnv) => join(wallmapHome(env), "settings.json");

/** What the user has changed from the defaults (bad entries are ignored; a damaged file means defaults). */
function stored(env?: NodeJS.ProcessEnv): Record<string, SettingValue> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file(env), "utf8"));
  } catch {
    return {};
  }
  const out: Record<string, SettingValue> = {};
  if (raw && typeof raw === "object") {
    // settings.json files written before the rename call the folder setting `boardsFolder`
    const old = raw as Record<string, unknown>;
    if ("boardsFolder" in old) {
      if (!("wallsFolder" in old)) old.wallsFolder = old.boardsFolder;
      delete old.boardsFolder;
    }
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      try {
        if (k in PERSONAL) out[k] = checkValue(PERSONAL, k, v);
      } catch {
        // an entry that no longer fits is ignored
      }
    }
  }
  return out;
}

export function personalSettings(env?: NodeJS.ProcessEnv): PersonalSettings {
  return { ...defaults(PERSONAL), ...stored(env) } as unknown as PersonalSettings;
}

/** Changes some settings (values checked first, all or none) and writes the file. Returns the settings now in force. */
export function setPersonal(patch: Record<string, unknown>, env?: NodeJS.ProcessEnv): PersonalSettings {
  const next = stored(env);
  const checked: Record<string, SettingValue> = {};
  for (const [k, v] of Object.entries(patch)) checked[k] = checkValue(PERSONAL, k, v);
  return write({ ...next, ...checked }, env);
}

/** Back to the defaults (all of them, or just these keys). */
export function resetPersonal(keys?: string[], env?: NodeJS.ProcessEnv): PersonalSettings {
  const next = stored(env);
  for (const k of keys ?? Object.keys(next)) delete next[k];
  return write(next, env);
}

function write(values: Record<string, SettingValue>, env?: NodeJS.ProcessEnv): PersonalSettings {
  const clean: Record<string, SettingValue> = {};
  for (const [k, v] of Object.entries(values)) if (v !== PERSONAL[k]!.default) clean[k] = v;
  const home = wallmapHome(env);
  if (!existsSync(home)) mkdirSync(home, { recursive: true });
  writeFileSync(file(env), `${JSON.stringify(clean, null, 2)}\n`);
  return personalSettings(env);
}

/** A cheap stamp of the settings file, so a server notices a change made by the CLI. */
export function personalStamp(env?: NodeJS.ProcessEnv): number {
  try {
    return statSync(file(env)).mtimeMs;
  } catch {
    return 0;
  }
}
