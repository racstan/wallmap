// Bundles the desktop shell: build/main.mjs (the main process, with the server inside), build/preload.cjs,
// and a copy of the root's built page in build/ui. Run `npm run build` in the repo root first (done by `npm run build` here).
import * as esbuild from "esbuild";
import { cpSync, existsSync, rmSync } from "node:fs";

const page = "../../dist/ui";
if (!existsSync(`${page}/index.html`)) throw new Error("The root build is missing. Run `npm run build` in the repo root first.");

rmSync("build", { recursive: true, force: true });
await esbuild.build({
  entryPoints: { main: "src/main.ts" },
  outdir: "build",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  external: ["electron"],
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  define: { __WALLMAP_BUILD__: JSON.stringify(new Date().toISOString()) },
  logLevel: "warning",
});
await esbuild.build({
  entryPoints: { preload: "src/preload.ts" },
  outdir: "build",
  outExtension: { ".js": ".cjs" },
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node22",
  external: ["electron"],
  logLevel: "warning",
});
cpSync(page, "build/ui", { recursive: true });
