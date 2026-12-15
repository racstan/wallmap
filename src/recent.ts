// The Walls opened lately, newest first, kept in ~/.wallmap/recent.json (WALLMAP_HOME moves it).
// The CLI works on the newest one when no --wall is given.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { wallmapHome } from "./home.js";
import { personalSettings } from "./settings/personal.js";

export { wallmapHome };

const KEEP = 20;

function file(env?: NodeJS.ProcessEnv): string {
  return join(wallmapHome(env), "recent.json");
}

interface Entry {
  path: string;
  /** ISO time the Wall was last opened (older files kept only the path). */
  at?: string;
}

function entries(env?: NodeJS.ProcessEnv): Entry[] {
  try {
    const list = JSON.parse(readFileSync(file(env), "utf8")) as unknown;
    if (!Array.isArray(list)) return [];
    const out: Entry[] = [];
    for (const item of list) {
      if (typeof item === "string") out.push({ path: item });
      else if (item && typeof item === "object" && typeof (item as Entry).path === "string") {
        const at = (item as Entry).at;
        out.push({ path: (item as Entry).path, at: typeof at === "string" ? at : undefined });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function recentWalls(env?: NodeJS.ProcessEnv): string[] {
  return entries(env).map((e) => e.path);
}

/** The recent Walls with when each was last opened (when known). */
export function recentEntries(env?: NodeJS.ProcessEnv): { path: string; at?: string }[] {
  return entries(env);
}

export function rememberWall(path: string, env?: NodeJS.ProcessEnv): void {
  const full = resolve(path);
  const same = (p: string) => (process.platform === "win32" ? p.toLowerCase() === full.toLowerCase() : p === full);
  const list = [{ path: full, at: new Date().toISOString() }, ...entries(env).filter((e) => !same(e.path))].slice(0, KEEP);
  mkdirSync(wallmapHome(env), { recursive: true });
  writeFileSync(file(env), `${JSON.stringify(list, null, 2)}
`);
}

/** The newest recent Wall that still exists. */
export function latestWall(env?: NodeJS.ProcessEnv): string | undefined {
  return recentWalls(env).find((p) => existsSync(p));
}

/** Documents\Wallmap (WALLMAP_WALLS moves it): the folder when the personal setting is empty. */
export function defaultWallsFolder(env: NodeJS.ProcessEnv = process.env): string {
  return (env.WALLMAP_WALLS ?? env.WALLMAP_BOARDS) ? resolve((env.WALLMAP_WALLS ?? env.WALLMAP_BOARDS)!) : join(homedir(), "Documents", "Wallmap");
}

/** The folder new Walls go in: the personal setting `wallsFolder`, else the default folder. */
export function wallsFolder(env: NodeJS.ProcessEnv = process.env): string {
  const chosen = personalSettings(env).wallsFolder.trim();
  return chosen ? resolve(chosen) : defaultWallsFolder(env);
}

/** Where a Wall named on the command line lives: a bare name goes in the default folder, with .wallmap added. */
export function wallPathFor(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const withExt = /\.wallmap$/i.test(name) ? name : `${name}.wallmap`;
  const bare = !/[\\/]/.test(withExt) && !/^[a-z]:/i.test(withExt);
  return bare ? join(wallsFolder(env), withExt) : resolve(withExt);
}
