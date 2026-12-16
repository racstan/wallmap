// Bundles the command line program into one file, dist/cli.js. tsc's dist/*.js stay beside it for
// the library (dist/index.js). node:sqlite is built into Node, so the bundle has no dependencies.
import * as esbuild from "esbuild";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

await esbuild.build({
  entryPoints: { cli: "src/cli.ts" },
  outdir: "dist",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  minify: true,
  banner: { js: '#!/usr/bin/env node\nimport { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  define: { __WALLMAP_BUILD__: JSON.stringify(new Date().toISOString()) },
  logLevel: "warning",
});

// The dashboard's page: dist/ui/ (served by `wallmap open`). Fonts are copied in so it works with no network.
rmSync("dist/ui", { recursive: true, force: true });
mkdirSync("dist/ui/fonts", { recursive: true });
await esbuild.build({
  entryPoints: { app: "src/ui/main.ts", sw: "src/ui/sw.ts" },
  outdir: "dist/ui",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  logLevel: "warning",
});
copyFileSync("src/ui/index.html", "dist/ui/index.html");
copyFileSync("src/ui/fonts.css", "dist/ui/fonts.css");
copyFileSync("src/ui/manifest.webmanifest", "dist/ui/manifest.webmanifest");
cpSync("src/ui/brand", "dist/ui/brand", { recursive: true }); // the logo and tab icons
const fonts = [
  ["cormorant-garamond", ["500-normal", "600-normal", "600-italic"]],
  ["figtree", ["400-normal", "500-normal", "600-normal"]],
];
/** node_modules/@fontsource/<family>, looked for here and in the folders above (a git worktree shares its parent's). */
function fontFolder(family) {
  for (let dir = resolve("."); ; dir = dirname(dir)) {
    const found = join(dir, "node_modules", "@fontsource", family, "files");
    if (existsSync(found)) return found;
    if (dirname(dir) === dir) throw new Error(`@fontsource/${family} is not installed. Run npm install.`);
  }
}
for (const [family, cuts] of fonts) {
  for (const cut of cuts) {
    cpSync(join(fontFolder(family), `${family}-latin-${cut}.woff2`), `dist/ui/fonts/${family}-latin-${cut}.woff2`);
  }
}
