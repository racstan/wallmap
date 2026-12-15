// Runs before every test file: tests never touch the real recent-Walls list or Documents\Wallmap.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import { removeTempDirs } from "./tmp.js";

const home = mkdtempSync(join(tmpdir(), "wallmap-home-"));
process.env.WALLMAP_HOME = home;
process.env.WALLMAP_WALLS = join(home, "walls");

afterAll(() => {
  removeTempDirs();
  rmSync(home, { recursive: true, force: true });
});
