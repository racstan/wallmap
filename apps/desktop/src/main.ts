// The Wallmap desktop app: the dashboard's server runs in this process (on any free port) and a window shows its page.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, type MenuItemConstructorOptions } from "electron";
import { basename, join } from "node:path";
import { startServer, type RunningServer } from "../../../src/server/server.js";
import { makeApi, type Api } from "./api.js";
import { runSmoke } from "./smoke.js";
import { loadWindowState, saveWindowState } from "./windowState.js";

const SITE = "https://racstanlicense.pages.dev/products/wallmap/";
const smoke = process.env.WALLMAP_SMOKE === "1";

interface Home {
  folder: string;
  recent: { path: string; name: string; exists: boolean; open: boolean }[];
  current: string;
}

let server: RunningServer | undefined;
let api: Api | undefined;
let origin = "";
let win: BrowserWindow | undefined;
let quitting = false;
/** .wallmap files asked for before the server is up (macOS open-file can arrive before ready). */
const pending: string[] = [];

/** The .wallmap files named on a command line. */
function wallPathsIn(argv: string[]): string[] {
  return argv.filter((a) => a.toLowerCase().endsWith(".wallmap") && !a.startsWith("-"));
}

pending.push(...wallPathsIn(process.argv.slice(1)));

if (!smoke && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start();
}

function start(): void {
  app.on("open-file", (event, path) => {
    event.preventDefault();
    if (api) void openWall(path);
    else pending.push(path);
  });
  app.on("second-instance", (_event, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    for (const p of wallPathsIn(argv.slice(1))) void openWall(p);
  });
  app.on("window-all-closed", () => app.quit());
  app.on("activate", () => {
    if (!win && server) createWindow();
  });
  app.on("before-quit", (event) => {
    if (quitting || !server) return;
    event.preventDefault();
    quitting = true;
    void server.close().finally(() => app.exit(0));
  });
  void app.whenReady().then(boot).catch((error: unknown) => {
    dialog.showErrorBox("Wallmap could not start", error instanceof Error ? error.message : String(error));
    app.exit(1);
  });
}

function uiDir(): string {
  // Packaged, the page is unpacked from the asar archive so the server reads plain files.
  return join(app.getAppPath(), "build", "ui").replace("app.asar", "app.asar.unpacked");
}

function iconPath(): string {
  return join(app.getAppPath(), "build-resources", "icon.png");
}

async function boot(): Promise<void> {
  const first = pending.shift();
  server = await startServer({ port: 0, uiDir: uiDir(), wallPath: first });
  origin = new URL(server.url).origin;
  api = makeApi(server.url, server.token);
  if (first) app.addRecentDocument(first);
  void server.closed.then(() => {
    // The page's Stop Wallmap action closed the server: the app ends with it.
    if (!quitting) {
      quitting = true;
      app.exit(0);
    }
  });

  registerIpc();
  await rebuildMenu();
  createWindow();
  for (const p of pending.splice(0)) void openWall(p);

  if (smoke) {
    const code = await runSmoke({ win: win!, api, server, openWall, origin });
    app.exit(code);
  }
}

function stateFile(): string {
  return join(app.getPath("userData"), "window-state.json");
}

function createWindow(): void {
  const state = loadWindowState(stateFile());
  const w = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: "Wallmap",
    icon: nativeImage.createFromPath(iconPath()),
    backgroundColor: "#FAF7F0",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: join(app.getAppPath(), "build", "preload.cjs") },
  });
  win = w;
  if (state.maximized) w.maximize();
  w.once("ready-to-show", () => {
    if (!smoke) w.show();
  });

  const remember = () => {
    if (w.isDestroyed()) return;
    const b = w.isMaximized() || w.isMinimized() ? (w.getNormalBounds?.() ?? w.getBounds()) : w.getBounds();
    saveWindowState(stateFile(), { ...b, maximized: w.isMaximized() });
  };
  w.on("resize", remember);
  w.on("move", remember);
  w.on("maximize", remember);
  w.on("unmaximize", remember);
  w.on("close", remember);
  w.on("closed", () => {
    if (win === w) win = undefined;
  });
  w.on("focus", () => void rebuildMenu());

  // The window shows only this app's own server. Anything else opens in the browser.
  const sameOrigin = (url: string) => {
    try {
      return new URL(url).origin === origin;
    } catch {
      return false;
    }
  };
  const external = (url: string) => {
    try {
      const u = new URL(url);
      if (u.protocol === "http:" || u.protocol === "https:") void shell.openExternal(u.href);
    } catch {
      // not a URL
    }
  };
  w.webContents.on("will-navigate", (event, url) => {
    if (sameOrigin(url)) return;
    event.preventDefault();
    external(url);
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (!sameOrigin(url)) external(url);
    return { action: "deny" };
  });
  void w.loadURL(server!.url);
}

/** Opens a Wall in the running server; the page follows through its server-sent change event. */
async function openWall(path: string): Promise<void> {
  if (!api) return;
  try {
    await api.post("/api/home/open", { path });
    app.addRecentDocument(path);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  } catch (error) {
    dialog.showErrorBox("Wallmap could not open that Wall", error instanceof Error ? error.message : String(error));
  }
  await rebuildMenu();
}

async function homeInfo(): Promise<Home | undefined> {
  try {
    return await api?.get<Home>("/api/home");
  } catch {
    return undefined;
  }
}

async function askNewWall(name: string): Promise<string | null> {
  const home = await homeInfo();
  const safe = name.trim().replace(/[\\/:*?"<>|]/g, "-") || "Wall";
  const options = { title: "Make a new Wall", defaultPath: join(home?.folder ?? app.getPath("documents"), `${safe}.wallmap`), filters: [{ name: "Wall", extensions: ["wallmap"] }] };
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return null;
  return result.filePath.toLowerCase().endsWith(".wallmap") ? result.filePath : `${result.filePath}.wallmap`;
}

async function askWallFile(): Promise<string | null> {
  const home = await homeInfo();
  const options = { title: "Open a Wall", defaultPath: home?.folder, properties: ["openFile" as const], filters: [{ name: "Wall", extensions: ["wallmap"] }] };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

/** File > New Wall…: a name from the file the user picks, made through the server. */
async function menuNewWall(): Promise<void> {
  const path = await askNewWall("New Wall");
  if (!path || !api) return;
  try {
    await api.post("/api/home/new", { name: basename(path).replace(/\.wallmap$/i, ""), path });
    app.addRecentDocument(path);
  } catch (error) {
    dialog.showErrorBox("Wallmap could not make that Wall", error instanceof Error ? error.message : String(error));
  }
  await rebuildMenu();
}

async function menuOpenWall(): Promise<void> {
  const path = await askWallFile();
  if (path) await openWall(path);
}

function registerIpc(): void {
  /** Only the app's own window, showing the app's own server, may ask for dialogs. */
  const trusted = (event: Electron.IpcMainInvokeEvent): boolean => {
    if (!win || event.sender !== win.webContents) return false;
    try {
      return new URL(event.senderFrame?.url ?? "").origin === origin;
    } catch {
      return false;
    }
  };
  ipcMain.handle("wallmap:choose-new-wall", (event, name: unknown) => (trusted(event) && typeof name === "string" ? askNewWall(name) : null));
  ipcMain.handle("wallmap:choose-wall-file", (event) => (trusted(event) ? askWallFile() : null));
}

/** File → Pair a Phone…: shows the window and opens its Settings sheet on the Phone tab (the page reads the hash). */
function menuPairPhone(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  void win.webContents.executeJavaScript('location.hash = "#settings=phone"').catch(() => undefined);
}

async function rebuildMenu(): Promise<void> {
  const home = await homeInfo();
  const recent: MenuItemConstructorOptions[] = (home?.recent ?? [])
    .filter((r) => r.exists)
    .slice(0, 10)
    .map((r) => ({ label: r.name, sublabel: r.path, click: () => void openWall(r.path) }));
  const mac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Wall…", accelerator: "CmdOrCtrl+N", click: () => void menuNewWall() },
        { label: "Open Wall…", accelerator: "CmdOrCtrl+O", click: () => void menuOpenWall() },
        { label: "Open Recent", submenu: recent.length ? recent : [{ label: "No recent Walls", enabled: false }] },
        { type: "separator" },
        {
          label: "Close Wall",
          enabled: !!home?.current,
          click: () =>
            void api?.post("/api/home/close").then(() => rebuildMenu(), () => undefined),
        },
        { type: "separator" },
        { label: "Pair a Phone…", click: () => menuPairPhone() },
        { type: "separator" },
        mac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    { role: "help", submenu: [{ label: "Wallmap website", click: () => void shell.openExternal(SITE) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
