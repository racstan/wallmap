// WALLMAP_SMOKE=1: drives the running app end to end and says SMOKE OK, or why not. Used by scripts/smoke.mjs.
import type { BrowserWindow } from "electron";
import { join } from "node:path";
import type { RunningServer } from "../../../src/server/server.js";
import type { Api } from "./api.js";

interface Scene {
  name: string;
  images: { id: number; caption: string }[];
}

export interface SmokeContext {
  win: BrowserWindow;
  api: Api;
  server: RunningServer;
  origin: string;
  openWall(path: string): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, check: () => Promise<boolean>, ms = 15000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}.`);
}

export async function runSmoke(c: SmokeContext): Promise<number> {
  const fail = (reason: string) => {
    console.error(`SMOKE FAILED: ${reason}`);
    return 1;
  };
  const timer = setTimeout(() => {
    console.error("SMOKE FAILED: timed out after 90 seconds.");
    process.exit(2);
  }, 90000);
  try {
    const folder = process.env.WALLMAP_WALLS;
    if (!folder) return fail("WALLMAP_WALLS is not set; the smoke test needs a temporary walls folder.");
    const page = (code: string) => c.win.webContents.executeJavaScript(code, true) as Promise<unknown>;

    await until("the window to load", async () => !c.win.webContents.isLoading());
    await until("the page to build itself", async () => (await page(`!!document.getElementById("name") && document.title.length > 0`)) === true);
    if ((await page(`typeof window.wallmapDesktop?.chooseNewWall`)) !== "function") return fail("The preload bridge is missing from the page.");
    if ((await page(`typeof require`)) !== "undefined") return fail("The page can reach Node.");
    console.log("page loaded:", await page(`document.title`));

    const first = join(folder, "Smoke.wallmap");
    await c.api.post("/api/home/new", { name: "Smoke", path: first });
    let scene = await c.api.get<Scene>("/api/wall");
    if (scene.name !== "Smoke" || scene.images.length !== 0) return fail(`A new Wall should be empty, got ${JSON.stringify(scene)}.`);
    await until("the page to show the new Wall", async () => (await page(`document.title`)) === "Smoke - Wallmap");

    await c.api.post("/api/ops", { ops: [{ op: "add_image", caption: "Smoke test" }] });
    scene = await c.api.get<Scene>("/api/wall");
    if (scene.images.length !== 1 || scene.images[0]?.caption !== "Smoke test") return fail(`The Placeholder Image was not added: ${JSON.stringify(scene)}.`);

    await c.api.post("/api/undo");
    scene = await c.api.get<Scene>("/api/wall");
    if (scene.images.length !== 0) return fail("Undo did not remove the Placeholder Image.");

    // The menu's route: open another Wall through the server and check the page follows.
    const second = join(folder, "Second.wallmap");
    await c.api.post("/api/home/new", { name: "Second", path: second });
    await until("the page to show Second", async () => (await page(`document.title`)) === "Second - Wallmap");
    await c.openWall(first);
    await until("the page to follow the menu's open", async () => (await page(`document.title`)) === "Smoke - Wallmap");

    console.log("SMOKE OK");
    return 0;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
}
