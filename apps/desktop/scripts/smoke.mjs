// npm run smoke: starts the built app with a fresh temporary home and walls folder, and waits for SMOKE OK.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const exe = process.env.WALLMAP_SMOKE_EXE ?? createRequire(import.meta.url)("electron"); // set it to test an installed or unpacked build
const temp = mkdtempSync(join(tmpdir(), "wallmap-smoke-"));
const env = {
  ...process.env,
  WALLMAP_SMOKE: "1",
  WALLMAP_HOME: join(temp, "home"),
  WALLMAP_WALLS: join(temp, "walls"),
  ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
};
delete env.ELECTRON_RUN_AS_NODE;
const args = process.env.WALLMAP_SMOKE_EXE ? [] : ["."];
if (process.platform === "linux") args.push("--no-sandbox"); // CI containers cannot set up Chromium's sandbox
const child = spawn(exe, args, { env, stdio: ["ignore", "pipe", "pipe"] });
let out = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (out += d));
const kill = setTimeout(() => child.kill(), 120000);
child.on("exit", (code) => {
  clearTimeout(kill);
  process.stdout.write(out);
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  } catch {}
  if (code === 0 && out.includes("SMOKE OK")) process.exit(0);
  console.error(`Smoke test failed (exit ${code}).`);
  process.exit(code || 1);
});
