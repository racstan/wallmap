// The Wallmap home folder: recent.json and settings.json live here (WALLMAP_HOME moves it).
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export function wallmapHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.WALLMAP_HOME ? resolve(env.WALLMAP_HOME) : join(homedir(), ".wallmap");
}
