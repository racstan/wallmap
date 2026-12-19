// The dashboard's server (docs/architecture/server.md): loopback only, serves the built page from
// dist/ui, the Wall as JSON, server-sent events when the Wall changes, and the writes the page makes
// (all through the same ops the MCP server uses, recorded as Changes by "dashboard").
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";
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
import { DeviceStore, type Device } from "./devices.js";
import * as z from "zod";

/** Reserved for Wallmap. */
export const DEFAULT_PORT = 27896;
/** The network listener's port when sharing on the home network is on (docs/adr/0005-mobile-companion-pwa.md). */
export const DEFAULT_LAN_PORT = 28912;
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;
const CODE_LIFETIME_MS = 5 * 60 * 1000;
const CODE_TRIES = 5;
const PAIR_GAP_MS = 500;
const DEVICE_COOKIE = "wallmap_device";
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
  ".webmanifest": "application/manifest+json",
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
  /** The network listener's port while sharing is on. 0 picks any free port. Default 28912 (env WALLMAP_LAN_PORT). */
  lanPort?: number;
  /** The clock, in ms since the epoch; tests move it to expire pairing codes. */
  now?: () => number;
}

export interface RunningServer {
  url: string;
  port: number;
  token: string;
  /** The network listener's actual port, or null while sharing is off (or could not start). */
  readonly lanPort: number | null;
  close(): Promise<void>;
  closed: Promise<void>;
}

/** The normal form of a typed pairing code: upper case, no spaces or dashes, O is 0, I and L are 1. */
export function normaliseCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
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

/** Whether a Host header is one the network listener answers to: an IPv4 or bracketed IPv6 literal, or a `.local` name, on this port. */
export function isLanHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const m = /^(\[[0-9a-fA-F:.]+\]|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.local)(?::(\d{1,5}))?$/i.exec(host);
  if (!m) return false;
  const name = m[1]!;
  if (/^\d/.test(name) && name.split(".").some((o) => Number(o) > 255)) return false;
  return Number(m[2] ?? 80) === port;
}

const isPrivate = (a: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
/** This computer's non-internal IPv4 addresses, home-network ranges first. */
function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push(i.address);
  return out.sort((a, b) => Number(isPrivate(b)) - Number(isPrivate(a)));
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
  const clock = options.now ?? Date.now;
  /** Open /api/events streams, with the device each belongs to (null on the loopback listener). */
  const clients = new Map<ServerResponse, string | null>();
  const origins: string[] = [];
  let server!: Server;
  let stopping = false;
  const devices = new DeviceStore(env, clock);
  const wantedLanPort = options.lanPort ?? (env.WALLMAP_LAN_PORT !== undefined && env.WALLMAP_LAN_PORT !== "" ? Number(env.WALLMAP_LAN_PORT) : DEFAULT_LAN_PORT);
  let lan: Server | undefined;
  let lanActual: number | null = null;
  let lanError = "";
  let lanChain: Promise<void> = Promise.resolve();
  const lanSockets = new Set<Socket>();
  const socketDevice = new WeakMap<Socket, string>();
  let pending: { code: string; expiresAt: number; tries: number } | null = null;
  let lastPairAttempt = -Infinity;
  let devicesSig = "";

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
    for (const c of clients.keys()) c.write(data);
  };
  const deviceSig = () => devices.list().map((d) => d.id).join(",");
  const announceDevices = () => {
    devicesSig = deviceSig();
    for (const c of clients.keys()) c.write(`event: devices\ndata: {}\n\n`);
  };
  /** Ends a device's live-update streams and drops its connections. */
  const cutDevice = (id: string) => {
    for (const [c, d] of [...clients]) if (d === id) {
      c.end();
      clients.delete(c);
    }
    for (const sock of lanSockets) if (socketDevice.get(sock) === id) sock.destroy();
  };
  const livePending = () => {
    if (pending && clock() >= pending.expiresAt) pending = null;
    return pending;
  };

  /** Opens or closes the network listener to match the personal setting. Calls are queued so they never overlap. */
  const applyLan = async (): Promise<void> => {
    if (stopping) return;
    const want = personalSettings(env).shareOnNetwork;
    const before = `${lan ? lanActual : ""}|${lanError}`;
    if (want && !lan) {
      lanError = "";
      const s = createServer((req, res) => run(req, res, true));
      s.on("connection", (sock) => {
        lanSockets.add(sock);
        sock.on("close", () => lanSockets.delete(sock));
      });
      try {
        await new Promise<void>((ok, fail) => {
          s.once("error", fail);
          s.listen(wantedLanPort, "0.0.0.0", () => {
            s.off("error", fail);
            ok();
          });
        });
        s.on("error", () => {});
        lan = s;
        lanActual = (s.address() as AddressInfo).port;
      } catch (error) {
        const e = error as NodeJS.ErrnoException;
        lanError = e.code === "EADDRINUSE" ? `Port ${wantedLanPort} is already in use by another program, so the phone cannot connect. Free it or set WALLMAP_LAN_PORT.` : `The network listener could not start: ${e.message}`;
      }
    } else if (!want) {
      if (lan) {
        const s = lan;
        lan = undefined;
        lanActual = null;
        for (const [c, d] of [...clients]) if (d !== null) {
          c.end();
          clients.delete(c);
        }
        await new Promise<void>((done) => {
          s.close(() => done());
          s.closeAllConnections();
        });
      }
      lanError = "";
      pending = null;
    }
    if (`${lan ? lanActual : ""}|${lanError}` !== before) announceDevices();
  };
  const syncLan = (): Promise<void> => (lanChain = lanChain.then(applyLan, applyLan));
  const announceSettings = () => {
    lastStamp = personalStamp(env);
    for (const c of clients.keys()) c.write(`event: settings\ndata: ${JSON.stringify({ stamp: lastStamp })}\n\n`);
  };
  /** Another process (the CLI, MCP) may have written: compare SQLite's data_version, and the personal settings file's stamp. */
  const poll = () => {
    if (personalStamp(env) !== lastStamp) {
      announceSettings();
      void syncLan();
    }
    if (lan) {
      const expired = pending !== null && clock() >= pending.expiresAt;
      if (expired) pending = null;
      const ids = new Set(devices.list().map((d) => d.id));
      for (const [c, d] of [...clients]) if (d !== null && !ids.has(d)) cutDevice(d);
      if (expired || deviceSig() !== devicesSig) announceDevices();
    }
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
    for (const c of clients.keys()) c.write(": keep-alive\n\n");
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
  const allowedWrite = (req: IncomingMessage, viaLan: boolean): boolean => {
    const origin = req.headers.origin;
    if (!origin || !(viaLan ? origin === `http://${req.headers.host}` : origins.includes(origin))) return false;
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

  const guarded = async (req: IncomingMessage, res: ServerResponse, viaLan: boolean, limit = MAX_JSON): Promise<Buffer | undefined> => {
    if (!allowedWrite(req, viaLan)) {
      json(res, 403, { error: "Writes must come from the Wallmap page itself." });
      return undefined;
    }
    const body = await readBody(req, limit);
    if (!body) json(res, 413, { error: limit > MAX_UPLOAD ? `That is too large (a video can be at most ${MAX_VIDEO_BYTES / 1024 / 1024} MB).` : "That is too large." });
    return body;
  };

  const devicesBody = () => {
    const p = livePending();
    const port = lanActual;
    return {
      sharing: personalSettings(env).shareOnNetwork,
      listening: lan !== undefined,
      port,
      addresses: lanAddresses(),
      error: lanError || null,
      devices: devices.list(),
      pending: p && { code: `${p.code.slice(0, 4)}-${p.code.slice(4)}`, expiresAt: p.expiresAt, urls: port === null ? [] : lanAddresses().map((a) => `http://${a}:${port}/pair#${p.code}`) },
    };
  };
  const cookieOf = (req: IncomingMessage, name: string): string | undefined => {
    for (const part of String(req.headers.cookie ?? "").split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return undefined;
  };

  /** A device on the network listener asks to pair: the one-time code and a name for itself (docs/adr/0005). */
  const pairRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: "Pairing must come from the Wallmap page itself." });
    const t = clock();
    if (t - lastPairAttempt < PAIR_GAP_MS) return json(res, 429, { error: "Too many tries. Wait a moment." });
    lastPairAttempt = t;
    const body = await readBody(req, 4096);
    let given: { code?: unknown; name?: unknown } = {};
    try {
      given = JSON.parse(body?.toString("utf8") || "{}") as typeof given;
    } catch {
      return json(res, 400, { error: "That was not valid JSON." });
    }
    const name = (typeof given.name === "string" ? given.name.trim() : "") || "Phone";
    if (name.length > 60) return json(res, 400, { error: "A device name is at most 60 characters." });
    const wrong = () => json(res, 403, { error: "That code is wrong or has expired. Make a new one on the computer." });
    const p = livePending();
    if (!p || typeof given.code !== "string") return wrong();
    const want = Buffer.from(p.code);
    const have = Buffer.from(normaliseCode(given.code).padEnd(CODE_LENGTH, "#").slice(0, CODE_LENGTH + 8));
    if (have.length !== want.length || !timingSafeEqual(have, want)) {
      if (++p.tries >= CODE_TRIES) pending = null;
      announceDevices();
      return wrong();
    }
    pending = null;
    const { id, token: deviceToken } = devices.add(name);
    announceDevices();
    return send(res, 200, MIME[".json"]!, JSON.stringify({ ok: true, id, name }), { "set-cookie": `${DEVICE_COOKIE}=${deviceToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
  };

  const handle = async (req: IncomingMessage, res: ServerResponse, viaLan: boolean): Promise<void> => {
    if (viaLan ? lanActual === null || !isLanHost(req.headers.host, lanActual) : !isLocalHost(req.headers.host)) return send(res, 421, "text/plain; charset=utf-8", viaLan ? "This server answers only on its own address.\n" : "This server answers only on localhost.\n");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const route = url.pathname;
    const sameSite = req.headers["sec-fetch-site"] !== "cross-site";
    let device: Device | undefined;

    if (viaLan) {
      const isApi = route.startsWith("/api/");
      const isRead = req.method === "GET" || req.method === "HEAD";
      // only the computer's own user may do these
      if (route === "/api/stop" || route === "/api/settings/personal" || route === "/api/home/import" || route.startsWith("/api/devices")) return json(res, 403, { error: "That can only be done on the computer." });
      if (route === "/api/pair" && req.method === "POST") return pairRequest(req, res);
      const open = !isApi ? isRead : route === "/api/ping" && isRead;
      if (!open) {
        device = devices.find(cookieOf(req, DEVICE_COOKIE));
        if (!device) return json(res, 401, { error: "This device is not paired." });
        devices.touch(device.id);
        socketDevice.set(req.socket, device.id);
      }
    } else if (route === "/api/pair") return send(res, 404, "text/plain; charset=utf-8", "Not found.\n");

    if (route === "/api/ping") return json(res, 200, viaLan ? { ok: true, wallmap: true, build: BUILD } : { ok: true, wallmap: true, pid: process.pid, wall: wall?.path ?? "", build: BUILD });
    if (route === "/api/session") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      return json(res, 200, { token });
    }

    if (req.method === "POST") {
      try {
        if (route === "/api/stop") {
          if ((await guarded(req, res, viaLan)) === undefined) return;
          json(res, 200, { ok: true });
          setTimeout(() => void close(), 100);
          return;
        }
        if (route === "/api/settings/personal") {
          const body = await guarded(req, res, viaLan);
          if (!body) return;
          const parsed = settingsBody.safeParse(JSON.parse(body.toString("utf8") || "{}"));
          if (!parsed.success) return json(res, 400, { error: "Give { patch } or { reset: true }." });
          if (parsed.data.reset) resetPersonal(undefined, env);
          else if (parsed.data.patch) setPersonal(parsed.data.patch, env);
          else return json(res, 400, { error: "Give { patch } or { reset: true }." });
          announceSettings();
          await syncLan();
          return json(res, 200, { personal: personalSettings(env) });
        }
        if (route === "/api/devices/pair") {
          if ((await guarded(req, res, viaLan)) === undefined) return;
          await syncLan();
          if (!personalSettings(env).shareOnNetwork) return json(res, 409, { error: "Turn on Share on the home network first." });
          const bytes = randomBytes(CODE_LENGTH);
          pending = { code: Array.from(bytes, (b) => CODE_ALPHABET[b & 31]).join(""), expiresAt: clock() + CODE_LIFETIME_MS, tries: 0 };
          announceDevices();
          return json(res, 200, devicesBody());
        }
        if (route === "/api/devices/remove") {
          const body = await guarded(req, res, viaLan);
          if (!body) return;
          const { id } = JSON.parse(body.toString("utf8") || "{}") as { id?: unknown };
          if (typeof id !== "string" || !devices.remove(id)) return json(res, 404, { error: "No such device." });
          cutDevice(id);
          announceDevices();
          return json(res, 200, devicesBody());
        }
        if (route === "/api/home/import") {
          const body = await guarded(req, res, viaLan, MAX_UPLOAD);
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
          const body = await guarded(req, res, viaLan);
          if (!body) return;
          const { name, path: chosen } = JSON.parse(body.toString("utf8") || "{}") as { name?: string; path?: string };
          if (viaLan && chosen !== undefined) return json(res, 403, { error: "A phone makes a Wall by name only." });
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
          const body = await guarded(req, res, viaLan);
          if (!body) return;
          const { path } = JSON.parse(body.toString("utf8") || "{}") as { path?: string };
          if (!path) return json(res, 400, { error: "Give the path of a .wallmap file." });
          if (viaLan) {
            const home = homeBody();
            const known = [...home.recent.map((r) => r.path), ...home.files.map((f) => f.path)];
            if (typeof path !== "string" || !known.some((k) => k.toLowerCase() === resolve(path).toLowerCase())) return json(res, 403, { error: "A phone opens only the Walls on the home page." });
          }
          attach(resolve(path));
          announce();
          return json(res, 200, { path: wall!.path });
        }
        if (route === "/api/home/close") {
          if ((await guarded(req, res, viaLan)) === undefined) return;
          wall?.close();
          wall = undefined;
          dataVersion = undefined;
          wallKey++;
          announce();
          return json(res, 200, { ok: true });
        }
        if (!wall) return json(res, 409, { error: "No Wall is open. Choose or make one on the home page." });
        if (route === "/api/ops") {
          const body = await guarded(req, res, viaLan);
          if (!body) return;
          const parsed = opsBody.safeParse(JSON.parse(body.toString("utf8") || "{}"));
          if (!parsed.success) return json(res, 400, { error: `Not a valid list of ops: ${parsed.error.issues[0]?.message ?? ""}` });
          const result = await runOps(wall, parsed.data.ops, parsed.data.summary);
          lastData = dataVersion?.get();
          announce();
          return json(res, 200, result);
        }
        if (route === "/api/settings/wall") {
          const body = await guarded(req, res, viaLan);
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
          const body = await guarded(req, res, viaLan, isVideo ? MAX_VIDEO_UPLOAD : MAX_UPLOAD);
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
          if ((await guarded(req, res, viaLan)) === undefined) return;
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

    if (route === "/api/devices") {
      if (!sameSite) return json(res, 403, { error: "Not from another site." });
      await syncLan();
      return json(res, 200, devicesBody());
    }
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
      clients.set(res, device?.id ?? null);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (route.startsWith("/api/")) return json(res, 404, { error: "Not found." });

    // the built page
    const rel = route === "/" || (viaLan && route === "/pair") ? "index.html" : decodeURIComponent(route.slice(1));
    const file = resolve(uiDir, rel);
    if ((file !== uiDir && !file.startsWith(uiDir + sep)) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "text/plain; charset=utf-8", "Not found.\n");
    return send(res, 200, MIME[extname(file).toLowerCase()] ?? "application/octet-stream", readFileSync(file), { "cache-control": extname(file) === ".woff2" ? "public, max-age=86400" : "no-cache" });
  };

  const run = (req: IncomingMessage, res: ServerResponse, viaLan: boolean) => {
    handle(req, res, viaLan).catch((error) => {
      if (!res.headersSent) json(res, 500, { error: (error as Error).message });
      else res.end();
    });
  };
  server = createServer((req, res) => run(req, res, false));

  const close = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    clearInterval(beat);
    for (const c of clients.keys()) c.end();
    clients.clear();
    await lanChain.catch(() => {});
    const lanServer = lan;
    lan = undefined;
    lanActual = null;
    await Promise.all([server, lanServer].map((s) => s && new Promise<void>((done) => {
      s.close(() => done());
      s.closeAllConnections();
    })));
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
    // Only a container sets WALLMAP_HOST (0.0.0.0), so a port published as 127.0.0.1:27896 reaches it;
    // the Host check above still refuses any name but localhost.
    server.listen(port, env.WALLMAP_HOST || "127.0.0.1", ok);
  });
  const actual = (server.address() as AddressInfo).port;
  origins.push(`http://127.0.0.1:${actual}`, `http://localhost:${actual}`);
  await syncLan();
  return { url: `http://127.0.0.1:${actual}/`, port: actual, token, get lanPort() { return lanActual; }, close, closed };
}
