// The dashboard's server (docs/architecture/server.md): loopback only, serves the built page from
// dist/ui, the Wall as JSON, server-sent events when the Wall changes, and the writes the page makes
// (all through the same ops the MCP server uses, recorded as Changes by "dashboard").
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Wall, WallError, WallFileError } from "../wall.js";
import { importCanvas } from "../canvas.js";
import { opObject, runOps } from "../ops.js";
import { MAX_VIDEO_BYTES, PictureError, pictureFromBytes } from "../images/source.js";
import { wallPathFor, wallsFolder, defaultWallsFolder, recentEntries, rememberWall } from "../recent.js";
import { personalSettings, personalStamp, resetPersonal, setPersonal } from "../settings/personal.js";
import { WALL, PERSONAL, SettingsError } from "../settings/spec.js";
import { BUILD } from "../version.js";
import * as z from "zod";

/** Reserved for Wallmap. */
export const DEFAULT_PORT = 27896;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_UPLOAD = 30 * 1024 * 1024;
/** An upload that says it is a video may be this big (the cap itself is MAX_VIDEO_BYTES in images/source.ts). */
const MAX_VIDEO_UPLOAD = MAX_VIDEO_BYTES + 1024 * 1024;

/** Reads a Range header for a body of `size` bytes: the first range only. "none" when absent, "bad" when it cannot be met. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | "none" | "bad" {
  if (!header) return "none";
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.split(",")[0]!.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "bad";
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "bad";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start >= size || start > end ? "bad" : { start, end };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export class PortBusyError extends Error {}

export interface ServeOptions {
  /** The Wall file to show first; without one the server starts in home mode. */
  wallPath?: string;
  /** 0 picks any free port. Default 27896. */
  port?: number;
  uiDir?: string;
  env?: NodeJS.ProcessEnv;
  /** How often the Wall file is checked for changes made by other processes. */
  pollMs?: number;
}

export interface RunningServer {
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
  closed: Promise<void>;
}

export function defaultUiDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const c of [join(here, "ui"), join(here, "..", "ui"), join(here, "..", "..", "dist", "ui")]) if (existsSync(join(c, "index.html"))) return resolve(c);
  return resolve(here, "ui");
}

/** Whether a Host header names this computer: a page on another name (DNS rebinding) is refused. */
export function isLocalHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.replace(/:\d+$/, "");
  return ["localhost", "127.0.0.1", "[::1]"].includes(name.toLowerCase());
}

const settingsBody = z.object({ patch: z.record(z.string(), z.unknown()).optional(), reset: z.boolean().optional() });
const opsBody = z.object({ ops: z.array(opObject).min(1).max(2000), summary: z.string().optional() });

export async function startServer(options: ServeOptions): Promise<RunningServer> {
  const env = options.env ?? process.env;
  const uiDir = resolve(options.uiDir ?? defaultUiDir());
  const token = randomBytes(24).toString("hex");
  let wall: Wall | undefined;
  let wallKey = 0;
  let dataVersion: { get(): unknown } | undefined;
  let lastData: unknown;
  let lastChange = 0;
  let lastStamp = personalStamp(env);
  const clients = new Set<ServerResponse>();
  const origins: string[] = [];
  let server!: Server;
  let stopping = false;

  const attach = (path: string) => {
    const next = Wall.open(path, "dashboard");
    wall?.close();
    wall = next;
    wallKey++;
    rememberWall(next.path, env);
    dataVersion = next.file.db.prepare("PRAGMA data_version");
    lastData = dataVersion.get();
    lastChange = next.scene().changeId;
  };
  if (options.wallPath) attach(resolve(options.wallPath));

  const announce = () => {
    const data = `event: change\ndata: ${JSON.stringify({ wall: wall?.path ?? "", key: wallKey })}\n\n`;
    for (const c of clients) c.write(data);
  };
  const announceSettings = () => {
    lastStamp = personalStamp(env);
    for (const c of clients) c.write(`event: settings\ndata: ${JSON.stringify({ stamp: lastStamp })}\n\n`);
  };
  /** Another process (the CLI, MCP) may have written: compare SQLite's data_version, and the personal settings file's stamp. */
  const poll = () => {
    if (personalStamp(env) !== lastStamp) announceSettings();
    if (!wall || !dataVersion) return;
    try {
      const now = dataVersion.get();
      if (JSON.stringify(now) !== JSON.stringify(lastData)) {
        lastData = now;
        announce();
      }
    } catch {
      // the file is busy; the next poll tries again
    }
  };
  const timer = setInterval(poll, options.pollMs ?? 250);
  const beat = setInterval(() => {
    for (const c of clients) c.write(": keep-alive\n\n");
  }, 20000);

  const send = (res: ServerResponse, status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-length": String(Buffer.byteLength(body)), ...extra });
    res.end(body);
  };
  const json = (res: ServerResponse, status: number, value: unknown) => send(res, status, MIME[".json"]!, JSON.stringify(value));

  const readBody = (req: IncomingMessage, limit: number): Promise<Buffer | undefined> =>
    new Promise((done) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > limit) {
          done(undefined);
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => done(Buffer.concat(chunks)));
      req.on("error", () => done(undefined));
    });

  /** A write must come from this server's own page: its Origin and its token. */
  const allowedWrite = (req: IncomingMessage): boolean => {
    const origin = req.headers.origin;
    if (!origin || !origins.includes(origin)) return false;
    const given = Buffer.from(String(req.headers["x-wallmap-token"] ?? ""));
    const want = Buffer.from(token);
    return given.length === want.length && timingSafeEqual(given, want);
  };

  const homeBody = () => {
    const folder = wallsFolder(env);
    const nameOf = (path: string): string => {
      try {
        const b = Wall.open(path, "dashboard");
        try {
          return b.name;
        } finally {
          b.close();
        }
      } catch {
        return basename(path).replace(/\.wallmap$/i, "");
      }
    };
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const recent = recentEntries(env).map((e) => {
      const exists = existsSync(e.path);
      return { path: e.path, name: exists ? nameOf(e.path) : basename(e.path).replace(/\.wallmap$/i, ""), at: e.at ?? null, exists, open: !!wall && same(wall.path, e.path) };
    });
    const files = existsSync(folder)
      ? readdirSync(folder)
          .filter((f) => /\.wallmap$/i.test(f))
          .map((f) => resolve(folder, f))
          .map((p) => ({ path: p, name: nameOf(p), modified: statSync(p).mtime.toISOString() }))
      : [];
    return { folder, defaultFolder: defaultWallsFolder(env), folderExists: existsSync(folder), files, recent, current: wall?.path ?? "", currentName: wall?.name ?? "" };
  };

  const settingsBodyOut = () => ({ personal: personalSettings(env), personalSpec: PERSONAL, wall: wall?.settings() ?? null, wallSpec: WALL });

  const guarded = async (req: IncomingMessage, res: ServerResponse, limit = MAX_JSON): Promise<Buffer | undefined> => {
    if (!allowedWrite(req)) {
      json(res, 403, { error: "Writes must come from the Wallmap page itself." });
      return undefined;
    }
    const body = await readBody(req, limit);
    if (!body) json(res, 413, { error: limit > MAX_UPLOAD ? `That is too large (a video can be at most ${MAX_VIDEO_BYTES / 1024 / 1024} MB).` : "That is too large." });
    return body;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!isLocalHost(req.headers.host)) return send(res, 421, "text/plain; charset=utf-8", "This server answers only on localhost.\n");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const route = url.pathname;
    const sameSite = req.headers["sec-fetch-site"] !== "cross-site";

    if (route === "/api/ping") return json(res, 200, { ok: true, wallmap: true, pid: process.pid, wall: wall?.path ?? "", build: BUILD });
    if (route === "/api/session") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      return json(res, 200, { token });
    }

    if (req.method === "POST") {
      try {
        if (route === "/api/stop") {
          if ((await guarded(req, res)) === undefined) return;
          json(res, 200, { ok: true });
          setTimeout(() => void close(), 100);
          return;
        }
        if (route === "/api/settings/personal") {
          const body = await guarded(req, res);
          if (!body) return;
          const parsed = settingsBody.safeParse(JSON.parse(body.toString("utf8") || "{}"));
          if (!parsed.success) return json(res, 400, { error: "Give { patch } or { reset: true }." });
          if (parsed.data.reset) resetPersonal(undefined, env);
          else if (parsed.data.patch) setPersonal(parsed.data.patch, env);
          else return json(res, 400, { error: "Give { patch } or { reset: true }." });
          announceSettings();
          return json(res, 200, { personal: personalSettings(env) });
        }
        if (route === "/api/home/import") {
          const body = await guarded(req, res, MAX_UPLOAD);
          if (!body) return;
          const fileName = decodeURIComponent(String(req.headers["x-wallmap-filename"] ?? "Imported.canvas"));
          const stem = basename(fileName).replace(/\.(canvas|json)$/i, "").replace(/[\\/:*?"<>|]/g, "-").trim() || "Imported";
          const folder = wallsFolder(env);
          mkdirSync(folder, { recursive: true });
          let name = stem;
          for (let n = 2; existsSync(join(folder, `${name}.wallmap`)); n++) name = `${stem} ${n}`;
          const temp = join(tmpdir(), `wallmap-import-${randomBytes(6).toString("hex")}.canvas`);
          writeFileSync(temp, body);
          const target = join(folder, `${name}.wallmap`);
          const made = Wall.create(target, name, "dashboard");
          try {
            const r = importCanvas(made, temp);
            const report = `Imported ${r.images} Images, ${r.links} Links and ${r.stacks} Stacks.${r.notes.map((n) => `\nNote: ${n}`).join("")}`;
            rememberWall(made.path, env);
            return json(res, 200, { name, path: target, report });
          } catch (error) {
            made.close();
            rmSync(target, { force: true });
            throw error;
          } finally {
            made.close();
            rmSync(temp, { force: true });
          }
        }
        if (route === "/api/home/new") {
          const body = await guarded(req, res);
          if (!body) return;
          const { name, path: chosen } = JSON.parse(body.toString("utf8") || "{}") as { name?: string; path?: string };
          if (!name?.trim()) return json(res, 400, { error: "A Wall needs a name." });
          // The desktop app's save dialog gives a full path; otherwise the name picks a file in the Walls folder.
          if (chosen !== undefined && (typeof chosen !== "string" || !chosen.toLowerCase().endsWith(".wallmap"))) return json(res, 400, { error: "A Wall file's name ends in .wallmap." });
          const path = chosen !== undefined ? resolve(chosen) : wallPathFor(name.trim().replace(/[\\/:*?"<>|]/g, "-"), env);
          if (chosen !== undefined && existsSync(path)) return json(res, 409, { error: "That file already exists. Choose another name." });
          mkdirSync(dirname(path), { recursive: true });
          Wall.create(path, name.trim(), "dashboard").close();
          attach(path);
          announce();
          return json(res, 200, { path });
        }
        if (route === "/api/home/open") {
          const body = await guarded(req, res);
          if (!body) return;
          const { path } = JSON.parse(body.toString("utf8") || "{}") as { path?: string };
          if (!path) return json(res, 400, { error: "Give the path of a .wallmap file." });
          attach(resolve(path));
          announce();
          return json(res, 200, { path: wall!.path });
        }
        if (route === "/api/home/close") {
          if ((await guarded(req, res)) === undefined) return;
          wall?.close();
          wall = undefined;
          dataVersion = undefined;
          wallKey++;
          announce();
          return json(res, 200, { ok: true });
        }
        if (!wall) return json(res, 409, { error: "No Wall is open. Choose or make one on the home page." });
        if (route === "/api/ops") {
          const body = await guarded(req, res);
          if (!body) return;
          const parsed = opsBody.safeParse(JSON.parse(body.toString("utf8") || "{}"));
          if (!parsed.success) return json(res, 400, { error: `Not a valid list of ops: ${parsed.error.issues[0]?.message ?? ""}` });
          const result = await runOps(wall, parsed.data.ops, parsed.data.summary);
          lastData = dataVersion?.get();
          announce();
          return json(res, 200, result);
        }
        if (route === "/api/settings/wall") {
          const body = await guarded(req, res);
          if (!body) return;
          const parsed = settingsBody.safeParse(JSON.parse(body.toString("utf8") || "{}"));
          if (!parsed.success) return json(res, 400, { error: "Give { patch } or { reset: true }." });
          if (parsed.data.reset) wall.resetSettings();
          else if (parsed.data.patch) wall.setSettings(parsed.data.patch);
          else return json(res, 400, { error: "Give { patch } or { reset: true }." });
          lastData = dataVersion?.get();
          announce();
          return json(res, 200, { wall: wall.settings() });
        }
        if (route === "/api/upload") {
          const isVideo = String(req.headers["x-wallmap-media"] ?? "").toLowerCase().startsWith("video/");
          const body = await guarded(req, res, isVideo ? MAX_VIDEO_UPLOAD : MAX_UPLOAD);
          if (!body) return;
          const q = url.searchParams;
          const num = (k: string) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : undefined);
          // width and height count for a video whose header could not be read; pictures ignore them
          const picture = pictureFromBytes(new Uint8Array(body), { width: num("width"), height: num("height") });
          if (q.has("image")) {
            // gives (or replaces) the picture of an Image already on the Wall
            const image = wall.setPicture(Number(q.get("image")), picture);
            lastData = dataVersion?.get();
            announce();
            return json(res, 200, { id: image.id });
          }
          const image = wall.addImage({ picture, caption: q.get("caption") ?? "", x: num("x"), y: num("y") });
          lastData = dataVersion?.get();
          announce();
          return json(res, 200, { id: image.id });
        }
        if (route === "/api/undo" || route === "/api/redo") {
          if ((await guarded(req, res)) === undefined) return;
          const change = route === "/api/undo" ? wall.undo() : wall.redo();
          lastData = dataVersion?.get();
          announce();
          return json(res, 200, { summary: change.summary });
        }
        return send(res, 404, "text/plain; charset=utf-8", "Not found.\n");
      } catch (error) {
        if (error instanceof WallError || error instanceof PictureError || error instanceof WallFileError || error instanceof SettingsError) return json(res, 400, { error: error.message });
        if (error instanceof SyntaxError) return json(res, 400, { error: "That was not valid JSON." });
        return json(res, 500, { error: (error as Error).message });
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain; charset=utf-8", "Method not allowed.\n");

    if (route === "/api/home") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      return json(res, 200, homeBody());
    }
    if (route === "/api/settings") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      return json(res, 200, settingsBodyOut());
    }
    if (route === "/api/search") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      if (!wall) return json(res, 409, { error: "No Wall is open." });
      const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      // an ID finds one thing: "12" or "#12" an Image, "L3", "link 3" or "link #3" a Link
      const linkId = /^(?:l|link\s*)#?\s*(\d+)$/.exec(q)?.[1];
      const imageId = /^#?\s*(\d+)$/.exec(q)?.[1];
      const found = q ? wall.images().filter((i) => String(i.id) === imageId || i.caption.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)) : [];
      // the ID first, then a Caption match, then one only in the Description
      const rank = (i: { id: number; caption: string }) => (String(i.id) === imageId ? -1 : i.caption.toLowerCase().startsWith(q) ? 0 : i.caption.toLowerCase().includes(q) ? 1 : 2);
      found.sort((a, b) => rank(a) - rank(b) || a.caption.localeCompare(b.caption));
      const links = q ? wall.links().filter((l) => String(l.id) === linkId || (l.label !== "" && l.label.toLowerCase().includes(q))) : [];
      links.sort((a, b) => Number(String(b.id) === linkId) - Number(String(a.id) === linkId) || a.id - b.id);
      return json(res, 200, {
        images: found.slice(0, 20).map((i) => ({ id: i.id, caption: i.caption, description: i.description.slice(0, 200), x: i.x, y: i.y, w: i.w, h: i.h, hasPicture: i.pictureId !== null })),
        links: links.slice(0, 10).map((l) => ({ id: l.id, from: l.from, to: l.to, label: l.label })),
      });
    }
    if (route === "/api/wall") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      if (!wall) return json(res, 409, { error: "No Wall is open." });
      try {
        return json(res, 200, { ...wall.scene(), key: wallKey, path: wall.path });
      } catch (error) {
        return json(res, 503, { error: `The Wall could not be read just now: ${(error as Error).message}` });
      }
    }
    if (route === "/api/history") {
      if (!sameSite || !wall) return json(res, wall ? 403 : 409, { error: "No." });
      return json(res, 200, { changes: wall.history(Math.min(200, Number(url.searchParams.get("limit")) || 30)) });
    }
    const pic = /^\/api\/picture\/(\d+)$/.exec(route);
    if (pic) {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      const id = Number(pic[1]);
      const meta = wall?.pictureMeta(id);
      if (!wall || !meta) return json(res, 404, { error: "No such picture." });
      const headers = { "cache-control": "private, max-age=31536000, immutable", "content-security-policy": "sandbox", "accept-ranges": "bytes" };
      const range = parseRange(req.headers.range, meta.size);
      if (range === "bad") return send(res, 416, "text/plain; charset=utf-8", "", { ...headers, "content-range": `bytes */${meta.size}` });
      if (range === "none") return send(res, 200, meta.mime, req.method === "HEAD" ? "" : Buffer.from(wall.picture(id)!.bytes), { ...headers, "content-length": String(meta.size) });
      // a slice is read by SQLite, so a video is never loaded whole for one Range request
      const part = req.method === "HEAD" ? Buffer.alloc(0) : Buffer.from(wall.pictureSlice(id, range.start, range.end - range.start + 1));
      return send(res, 206, meta.mime, part, { ...headers, "content-range": `bytes ${range.start}-${range.end}/${meta.size}`, "content-length": String(range.end - range.start + 1) });
    }
    if (route === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(`event: hello\ndata: ${JSON.stringify({ wall: wall?.path ?? "", key: wallKey, change: lastChange })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (route.startsWith("/api/")) return json(res, 404, { error: "Not found." });

    // the built page
    const rel = route === "/" ? "index.html" : decodeURIComponent(route.slice(1));
    const file = resolve(uiDir, rel);
    if ((file !== uiDir && !file.startsWith(uiDir + sep)) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "text/plain; charset=utf-8", "Not found.\n");
    return send(res, 200, MIME[extname(file).toLowerCase()] ?? "application/octet-stream", readFileSync(file), { "cache-control": extname(file) === ".woff2" ? "public, max-age=86400" : "no-cache" });
  };

  server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) json(res, 500, { error: (error as Error).message });
      else res.end();
    });
  });

  const close = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    clearInterval(beat);
    for (const c of clients) c.end();
    clients.clear();
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
    wall?.close();
    wall = undefined;
    closedResolve();
  };
  let closedResolve!: () => void;
  const closed = new Promise<void>((r) => (closedResolve = r));

  const port = options.port ?? DEFAULT_PORT;
  await new Promise<void>((ok, fail) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      clearInterval(timer);
      clearInterval(beat);
      wall?.close();
      fail(error.code === "EADDRINUSE" ? new PortBusyError(`Port ${port} is already in use by another program. Pick another with --port <n>.`) : error);
    });
    server.listen(port, "127.0.0.1", ok);
  });
  const actual = (server.address() as AddressInfo).port;
  origins.push(`http://127.0.0.1:${actual}`, `http://localhost:${actual}`);
  return { url: `http://127.0.0.1:${actual}/`, port: actual, token, close, closed };
}
