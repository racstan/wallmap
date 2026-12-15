// `wallmap serve` runs the dashboard's server in the foreground; `wallmap open` finds the one that runs
// on the port (or starts one in the background), shows a Board on it, prints its address and opens the browser.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Board } from "../board.js";
import { latestBoard, rememberBoard, wallmapHome } from "../recent.js";
import { BUILD } from "../version.js";
import { DEFAULT_PORT, PortBusyError, startServer } from "./server.js";

interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  env: NodeJS.ProcessEnv;
}

export interface ServerArgs {
  board?: string;
  port?: string;
  noOpen?: boolean;
  stop?: boolean;
}

export interface OpenDeps {
  cliPath?: string;
  openBrowser?: (url: string) => void;
  startupMs?: number;
}

export class ServerUsageError extends Error {}

function portOf(text: string | undefined): number {
  if (text === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(text) || Number(text) > 65535) throw new ServerUsageError(`--port takes a port number, such as ${DEFAULT_PORT}.`);
  return Number(text);
}

/** The Board to show: the one named, else the last used; none means home mode. */
function boardToServe(args: ServerArgs, io: Io): string | undefined {
  const path = args.board ? resolve(args.board) : latestBoard(io.env);
  if (!path) return undefined;
  const checked = Board.open(path, "dashboard"); // a clear error now, not in the background
  const full = checked.path;
  checked.close();
  rememberBoard(full, io.env);
  return full;
}

export async function runServe(args: ServerArgs, io: Io): Promise<number> {
  const path = boardToServe(args, io);
  const port = portOf(args.port);
  try {
    const server = await startServer({ boardPath: path, port, env: io.env });
    io.out(path ? `Serving ${path} at ${server.url}\nPress Ctrl+C to stop.\n` : `Wallmap is running at ${server.url} (choose a Board on the home page).\nPress Ctrl+C to stop.\n`);
    const stop = () => void server.close();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    await server.closed;
    return 0;
  } catch (error) {
    if (error instanceof PortBusyError) throw new ServerUsageError(error.message);
    throw error;
  }
}

export function openInBrowser(url: string): void {
  const [command, argv] = process.platform === "win32" ? ["explorer.exe", [url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(command!, argv as string[], { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
  } catch {
    // the address is printed anyway
  }
}

interface Ping {
  wallmap?: boolean;
  pid?: number;
  board?: string;
  build?: string;
}

async function ping(port: number): Promise<Ping | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return (await res.json()) as Ping;
  } catch {
    return undefined;
  }
}

/** Calls a write route of a running server the way its own page does (Origin and token). */
async function post(port: number, route: string, body: unknown): Promise<boolean> {
  const origin = `http://127.0.0.1:${port}`;
  try {
    const session = (await (await fetch(`${origin}/api/session`, { signal: AbortSignal.timeout(3000) })).json()) as { token?: string };
    const res = await fetch(`${origin}${route}`, {
      method: "POST",
      headers: { origin, "x-wallmap-token": session.token ?? "", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const same = (a: string, b: string) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

export async function runOpen(args: ServerArgs, io: Io, deps: OpenDeps = {}): Promise<number> {
  const port = portOf(args.port);
  let running = await ping(port);
  if (running && !running.wallmap) {
    throw new ServerUsageError(`Port ${port} is in use by another program, not Wallmap. Pick another with: wallmap open --port <n>`);
  }
  if (args.stop) {
    if (!running) {
      io.out("No Wallmap server is running.\n");
      return 0;
    }
    await post(port, "/api/stop", {});
    for (let i = 0; i < 50 && (await ping(port)); i++) await sleep(100);
    io.out("Stopped Wallmap.\n");
    return 0;
  }
  const path = boardToServe(args, io);
  if (running && running.build !== BUILD) {
    io.out("Restarting Wallmap with the new version.\n");
    await post(port, "/api/stop", {});
    for (let i = 0; i < 50 && (await ping(port)); i++) await sleep(100);
    running = undefined;
  }
  let showing = !!running && !!path && !!running.board && same(running.board, path);
  if (!running) {
    const home = wallmapHome(io.env);
    mkdirSync(home, { recursive: true });
    const log = join(home, "server.log");
    try {
      if (statSync(log).size > 1_048_576) rmSync(log, { force: true });
    } catch {
      // no log yet
    }
    const fd = openSync(log, "a");
    try {
      spawn(process.execPath, [deps.cliPath ?? process.argv[1]!, "serve", ...(path ? ["--board", path] : []), "--port", String(port)], {
        detached: true,
        windowsHide: true,
        stdio: ["ignore", fd, fd],
        env: io.env,
      }).on("error", () => undefined).unref();
    } finally {
      closeSync(fd);
    }
    const deadline = Date.now() + (deps.startupMs ?? 15000);
    while (!running && Date.now() < deadline) {
      await sleep(150);
      running = await ping(port);
    }
    if (!running?.wallmap) {
      io.err(`The server did not start (is port ${port} in use? try --port <n>). What it said is in ${log}\n`);
      return 1;
    }
    showing = true;
  }
  if (path && !showing && !(await post(port, "/api/home/open", { path }))) io.err("Wallmap is already running, but it would not switch to that Board. Choose it on the home page.\n");
  const address = `http://127.0.0.1:${port}/`;
  io.out(`${address}\n`);
  if (!args.noOpen) (deps.openBrowser ?? openInBrowser)(address);
  return 0;
}
