// Paired devices (docs/adr/0005-mobile-companion-pwa.md): devices.json in the Wallmap home folder holds, for
// each phone, a name and a SHA-256 hash of its token, never the token itself.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wallmapHome } from "../home.js";

export interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeen: string;
}
interface Stored extends Device {
  hash: string;
}

const TOUCH_EVERY_MS = 60_000;
const sha = (token: string) => createHash("sha256").update(token).digest("hex");

export class DeviceStore {
  private items: Stored[] = [];
  private mtime = -1;
  private lastWrite = new Map<string, number>();

  constructor(
    private readonly env?: NodeJS.ProcessEnv,
    private readonly now: () => number = Date.now,
  ) {}

  private get file(): string {
    return join(wallmapHome(this.env), "devices.json");
  }

  /** Re-reads the file when another process changed it, so a removal made elsewhere counts at once. */
  private load(): void {
    let m = 0;
    try {
      m = statSync(this.file).mtimeMs;
    } catch {
      this.items = [];
      this.mtime = 0;
      return;
    }
    if (m === this.mtime) return;
    try {
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as unknown;
      this.items = Array.isArray(raw)
        ? raw.filter((d): d is Stored => !!d && typeof d.id === "string" && typeof d.hash === "string" && typeof d.name === "string").map((d) => ({ id: d.id, name: d.name, hash: d.hash, createdAt: String(d.createdAt ?? ""), lastSeen: String(d.lastSeen ?? "") }))
        : [];
    } catch {
      this.items = [];
    }
    this.mtime = m;
  }

  private save(): void {
    const home = wallmapHome(this.env);
    if (!existsSync(home)) mkdirSync(home, { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(this.items, null, 2)}\n`);
    try {
      this.mtime = statSync(this.file).mtimeMs;
    } catch {
      this.mtime = -1;
    }
  }

  list(): Device[] {
    this.load();
    return this.items.map(({ id, name, createdAt, lastSeen }) => ({ id, name, createdAt, lastSeen }));
  }

  add(name: string): { id: string; token: string } {
    this.load();
    const token = randomBytes(32).toString("hex");
    const id = randomBytes(6).toString("hex");
    const at = new Date(this.now()).toISOString();
    this.items.push({ id, name, hash: sha(token), createdAt: at, lastSeen: at });
    this.lastWrite.set(id, this.now());
    this.save();
    return { id, token };
  }

  /** The device that holds this token, if any (compared by hash, in constant time). */
  find(token: string | undefined): Device | undefined {
    if (!token) return undefined;
    this.load();
    const want = Buffer.from(sha(token), "hex");
    let found: Stored | undefined;
    for (const d of this.items) {
      const have = Buffer.from(d.hash, "hex");
      if (have.length === want.length && timingSafeEqual(have, want)) found = d;
    }
    return found && { id: found.id, name: found.name, createdAt: found.createdAt, lastSeen: found.lastSeen };
  }

  remove(id: string): boolean {
    this.load();
    const n = this.items.length;
    this.items = this.items.filter((d) => d.id !== id);
    if (this.items.length === n) return false;
    this.lastWrite.delete(id);
    this.save();
    return true;
  }

  /** Records that the device was seen, writing the file at most once a minute per device. */
  touch(id: string): void {
    const d = this.items.find((x) => x.id === id);
    if (!d) return;
    const t = this.now();
    if (t - (this.lastWrite.get(id) ?? 0) < TOUCH_EVERY_MS) return;
    this.lastWrite.set(id, t);
    d.lastSeen = new Date(t).toISOString();
    this.save();
  }
}
