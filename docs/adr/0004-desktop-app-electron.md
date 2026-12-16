# Desktop app with Electron, around the same server and page

Wallmap's desktop app is an Electron window around the dashboard. Its main process starts the existing server (`src/server`) in-process on a free 127.0.0.1 port, with its session token, and loads the same page in a BrowserWindow. It lives in `apps/desktop/` with its own `package.json`, so the `wallmap` npm package keeps only its two runtime dependencies.

We chose Electron over Tauri (which ADR 0003 had in mind) because Electron ships a Node with `node:sqlite`: the store, the server and the page run unchanged, with no sidecar process and no second implementation of the server in Rust. The cost is a larger download (Electron bundles Chromium), which we accept for a single-user app whose data stays in one `.wallmap` file. A Wall stays one SQLite file; the desktop app adds no second data store, and the CLI and MCP server can work on the same Wall while the window is open (it updates live, as the browser dashboard does).

Native touches go through a small preload bridge (`window.wallmapDesktop`, for New and Open file dialogs); the page falls back to its browser behaviour when the bridge is absent. The window is locked to the server's origin (contextIsolation, sandbox, no nodeIntegration); other links open in the system browser.

Installers (NSIS, dmg, AppImage) are built by electron-builder in GitHub Actions only on a `v*` tag or a manual run, and are unsigned for now: see [desktop](../architecture/desktop.md) for signing later.
