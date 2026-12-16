import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Wall } from "../src/wall.js";
import { isLanHost, normaliseCode, startServer, type RunningServer } from "../src/server/server.js";
import { closeLater, tempDir } from "./tmp.js";

const running: RunningServer[] = [];
afterEach(async () => {
  for (const s of running.splice(0)) await s.close();
});

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: any;
}

/** A raw HTTP request, so the test can choose the Host header (fetch will not let it). */
function raw(port: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<Reply> {
  return new Promise((done, fail) => {
    const body = o.body === undefined ? undefined : JSON.stringify(o.body);
    const req = request({ host: "127.0.0.1", port, path, method: o.method ?? "GET", headers: { ...(body ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) } : {}), ...o.headers }, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        done({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on("error", fail);
    req.end(body);
  });
}

const refused = (port: number) =>
  new Promise<boolean>((done) => {
    const s = connect(port, "127.0.0.1");
    s.once("connect", () => {
      s.destroy();
      done(false);
    });
    s.once("error", () => done(true));
  });

async function setup() {
  const dir = tempDir();
  const wallPath = join(dir, "s.wallmap");
  const w = Wall.create(wallPath, "Served", "cli");
  w.addImage({ caption: "First" });
  w.close();
  mkdirSync(join(dir, "ui"));
  writeFileSync(join(dir, "ui", "index.html"), "<!doctype html><title>Wallmap</title>");
  writeFileSync(join(dir, "ui", "app.js"), "// app");
  const home = join(dir, "home");
  const env = { WALLMAP_HOME: home, WALLMAP_WALLS: join(dir, "walls") };
  let clock = 1_700_000_000_000;
  const server = await startServer({ wallPath, port: 0, lanPort: 0, pollMs: 50, env, uiDir: join(dir, "ui"), now: () => clock });
  running.push(server);
  const origin = server.url.replace(/\/$/, "");
  const local = (route: string, body?: unknown) =>
    fetch(origin + route, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json", origin, "x-wallmap-token": server.token }, body: JSON.stringify(body) });
  const share = async (on: boolean) => (await local("/api/settings/personal", { patch: { shareOnNetwork: on } })).status;
  const lanPort = () => server.lanPort!;
  const lanHeaders = (extra: Record<string, string> = {}) => ({ host: `127.0.0.1:${lanPort()}`, ...extra });
  const tick = (ms = 600) => void (clock += ms);
  const makeCode = async () => {
    const r = (await (await local("/api/devices/pair", {})).json()) as { pending: { code: string } };
    return r.pending.code;
  };
  /** Pairs a device on the network listener; returns the cookie and its id. */
  const pair = async (name = "Test phone") => {
    const code = await makeCode();
    tick();
    const r = await raw(lanPort(), "/api/pair", { method: "POST", headers: lanHeaders({ origin: `http://127.0.0.1:${lanPort()}` }), body: { code, name } });
    expect(r.status).toBe(200);
    const cookie = String(r.headers["set-cookie"]).split(";")[0]!;
    return { cookie, id: r.json.id as string, reply: r };
  };
  const lan = (path: string, cookie?: string, o: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => raw(lanPort(), path, { method: o.method, body: o.body, headers: lanHeaders({ ...(cookie ? { cookie } : {}), ...o.headers }) });
  /** A write from a paired device: its own Origin and the session token. */
  const lanWrite = async (path: string, cookie: string, body: unknown) => {
    const t = (await lan("/api/session", cookie)).json.token as string;
    return lan(path, cookie, { method: "POST", body, headers: { origin: `http://127.0.0.1:${lanPort()}`, "x-wallmap-token": t } });
  };
  return { server, dir, home, wallPath, local, share, lanPort, lanHeaders, tick, makeCode, pair, lan, lanWrite };
}

describe("sharing on the home network", () => {
  it("listens on the network port only while the setting is on", async () => {
    const t = await setup();
    expect(t.server.lanPort).toBeNull();
    expect(((await (await t.local("/api/devices")).json()) as { sharing: boolean; listening: boolean }).listening).toBe(false);
    expect(await t.share(true)).toBe(200);
    const port = t.lanPort();
    expect(port).toBeGreaterThan(0);
    expect(((await (await t.local("/api/devices")).json()) as { listening: boolean; port: number }).port).toBe(port);
    expect((await raw(port, "/api/ping", { headers: t.lanHeaders() })).status).toBe(200);
    expect(await t.share(false)).toBe(200);
    expect(t.server.lanPort).toBeNull();
    expect(await refused(port)).toBe(true);
  });

  it("opens the listener at startup when the setting is already on, and keeps loopback as it was", async () => {
    const dir = tempDir();
    const env = { WALLMAP_HOME: join(dir, "home") };
    mkdirSync(env.WALLMAP_HOME);
    writeFileSync(join(env.WALLMAP_HOME, "settings.json"), JSON.stringify({ shareOnNetwork: true }));
    const server = await startServer({ port: 0, lanPort: 0, env, uiDir: join(dir, "ui") });
    running.push(server);
    expect(server.lanPort).toBeGreaterThan(0);
    expect((await fetch(`${server.url}api/ping`)).status).toBe(200);
  });

  it("does not crash when the network port is taken", async () => {
    const a = await setup();
    await a.share(true);
    const dir = tempDir();
    const env = { WALLMAP_HOME: join(dir, "home") };
    mkdirSync(env.WALLMAP_HOME);
    writeFileSync(join(env.WALLMAP_HOME, "settings.json"), JSON.stringify({ shareOnNetwork: true }));
    const b = await startServer({ port: 0, lanPort: a.lanPort(), env, uiDir: join(dir, "ui") });
    running.push(b);
    expect(b.lanPort).toBeNull();
    const body = (await (await fetch(`${b.url}api/devices`)).json()) as { error: string; listening: boolean };
    expect(body.listening).toBe(false);
    expect(body.error).toMatch(/already in use/);
  });

  it("recognises the Host names the network listener answers to", () => {
    expect([isLanHost("192.168.1.23:28912", 28912), isLanHost("[fe80::1]:28912", 28912), isLanHost("my-pc.local:28912", 28912), isLanHost("10.0.0.5", 80)]).toEqual([true, true, true, true]);
    expect([isLanHost("evil.example:28912", 28912), isLanHost("192.168.1.23:1", 28912), isLanHost("192.168.1.23", 28912), isLanHost("999.1.1.1:28912", 28912), isLanHost("localhost:28912", 28912), isLanHost("a.local.evil.com:28912", 28912), isLanHost(undefined, 28912)]).toEqual([false, false, false, false, false, false, false]);
    expect(normaliseCode("ab cd-e0l1")).toBe("ABCDE011");
  });

  it("refuses an unpaired device everything but the page and the pair request", async () => {
    const t = await setup();
    await t.share(true);
    for (const path of ["/api/wall", "/api/session", "/api/picture/1", "/api/events", "/api/home"]) {
      const r = await t.lan(path);
      expect(r.status, path).toBe(401);
      expect(r.json.error).toBe("This device is not paired.");
    }
    expect((await raw(t.lanPort(), "/api/wall", { headers: { host: `evil.example:${t.lanPort()}` } })).status).toBe(421);
    expect((await raw(t.lanPort(), "/api/wall", { headers: { host: "127.0.0.1:1" } })).status).toBe(421);
    expect((await raw(t.lanPort(), "/api/ping", { headers: { host: "localhost" } })).status).toBe(421);
    const page = await t.lan("/pair");
    expect(page.status).toBe(200);
    expect(page.text).toContain("<title>Wallmap");
    expect((await t.lan("/app.js")).status).toBe(200);
    const ping = await t.lan("/api/ping");
    expect(ping.status).toBe(200);
    expect(ping.json.wall).toBeUndefined();
    expect((await t.lan("/api/ops", undefined, { method: "POST", body: { ops: [] } })).status).toBe(401);
  });

  it("pairs a phone with a one-time code, then it can read and write like the page", async () => {
    const t = await setup();
    expect((await t.local("/api/devices/pair", {})).status).toBe(409);
    await t.share(true);
    const made = (await (await t.local("/api/devices/pair", {})).json()) as { pending: { code: string; expiresAt: number; urls: string[] }; devices: unknown[] };
    expect(made.pending.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    for (const u of made.pending.urls) expect(u).toBe(`http://${new URL(u).hostname}:${t.lanPort()}/pair#${made.pending.code.replace("-", "")}`);
    t.tick();
    // typed loosely: lower case with a space
    const typed = made.pending.code.toLowerCase().replace("-", " ");
    const r = await raw(t.lanPort(), "/api/pair", { method: "POST", headers: t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` }), body: { code: typed, name: "  Rachit's phone  " } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, name: "Rachit's phone" });
    const cookieLine = String(r.headers["set-cookie"]);
    expect(cookieLine).toMatch(/^wallmap_device=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=31536000$/);
    const cookie = cookieLine.split(";")[0]!;

    const wall = await t.lan("/api/wall", cookie);
    expect(wall.status).toBe(200);
    expect(wall.json.images.map((i: { caption: string }) => i.caption)).toEqual(["First"]);
    expect((await t.lan("/api/session", cookie)).json.token).toBe(t.server.token);

    // a write needs the Origin of this listener and the token
    const write = await t.lanWrite("/api/ops", cookie, { ops: [{ op: "add_image", caption: "From the phone" }] });
    expect(write.status).toBe(200);
    expect((await t.lan("/api/ops", cookie, { method: "POST", body: { ops: [{ op: "add_image", caption: "x" }] }, headers: { origin: `http://127.0.0.1:${t.lanPort()}` } })).status).toBe(403);
    const token = t.server.token;
    expect((await t.lan("/api/ops", cookie, { method: "POST", body: { ops: [{ op: "add_image", caption: "x" }] }, headers: { origin: "http://evil.example", "x-wallmap-token": token } })).status).toBe(403);
    const list = (await (await t.local("/api/devices")).json()) as { devices: { name: string }[]; pending: unknown };
    expect(list.devices.map((d) => d.name)).toEqual(["Rachit's phone"]);
    expect(list.pending).toBeNull();
    expect(JSON.stringify(list)).not.toContain("hash");
  });

  it("names a device Phone by default and refuses a name over 60 characters", async () => {
    const t = await setup();
    await t.share(true);
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    const code = await t.makeCode();
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code, name: "x".repeat(61) } })).status).toBe(400);
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code, name: "  " } })).json.name).toBe("Phone");
  });

  it("burns a code after five wrong tries, and counts each one", async () => {
    const t = await setup();
    await t.share(true);
    const code = await t.makeCode();
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    for (let i = 0; i < 5; i++) {
      t.tick();
      expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code: "00000000", name: "x" } })).status).toBe(403);
    }
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code, name: "x" } })).status).toBe(403);
    expect(((await (await t.local("/api/devices")).json()) as { pending: unknown; devices: unknown[] }).pending).toBeNull();
    expect(((await (await t.local("/api/devices")).json()) as { devices: unknown[] }).devices).toHaveLength(0);
  });

  it("still accepts the code after four wrong tries", async () => {
    const t = await setup();
    await t.share(true);
    const code = await t.makeCode();
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    for (let i = 0; i < 4; i++) {
      t.tick();
      await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code: "ZZZZZZZZ" } });
    }
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code } })).status).toBe(200);
  });

  it("expires a code after five minutes and uses it once", async () => {
    const t = await setup();
    await t.share(true);
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    const old = await t.makeCode();
    t.tick(5 * 60 * 1000 + 1);
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code: old } })).status).toBe(403);
    expect(((await (await t.local("/api/devices")).json()) as { pending: unknown }).pending).toBeNull();

    const code = await t.makeCode();
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code } })).status).toBe(200);
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code } })).status).toBe(403);
  });

  it("keeps one code at a time, a new one replacing the old", async () => {
    const t = await setup();
    await t.share(true);
    const first = await t.makeCode();
    const second = await t.makeCode();
    expect(second).not.toBe(first);
    t.tick();
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code: first } })).status).toBe(403);
  });

  it("wants the page's Origin to pair, and one try every half second", async () => {
    const t = await setup();
    await t.share(true);
    const code = await t.makeCode();
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: t.lanHeaders({ origin: "http://evil.example" }), body: { code } })).status).toBe(403);
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: t.lanHeaders(), body: { code } })).status).toBe(403);
    const head = t.lanHeaders({ origin: `http://127.0.0.1:${t.lanPort()}` });
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code: "AAAAAAAA" } })).status).toBe(403);
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code } })).status).toBe(429);
    t.tick();
    expect((await raw(t.lanPort(), "/api/pair", { method: "POST", headers: head, body: { code } })).status).toBe(200);
  });

  it("keeps only a hash of the token on disk", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie, id } = await t.pair("Hashed");
    const file = readFileSync(join(t.home, "devices.json"), "utf8");
    const token = cookie.split("=")[1]!;
    expect(file).not.toContain(token);
    const stored = JSON.parse(file) as { id: string; name: string; hash: string; createdAt: string; lastSeen: string }[];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id, name: "Hashed" });
    expect(stored[0]!.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("revokes a device: its next request is refused and its live stream ends", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie, id } = await t.pair();
    const ended = new Promise<void>((done, fail) => {
      const req = request({ host: "127.0.0.1", port: t.lanPort(), path: "/api/events", headers: t.lanHeaders({ cookie }), agent: false }, (res) => {
        expect(res.statusCode).toBe(200);
        res.on("data", () => {});
        res.on("end", done);
        res.on("close", done);
        res.on("error", () => done());
      });
      req.on("error", () => done());
      req.end();
      setTimeout(() => fail(new Error("stream did not end")), 4000);
    });
    await new Promise((r) => setTimeout(r, 150));
    expect((await t.local("/api/devices/remove", { id })).status).toBe(200);
    await ended;
    expect((await t.lan("/api/wall", cookie)).status).toBe(401);
    expect((await t.local("/api/devices/remove", { id })).status).toBe(404);
    expect(((await (await t.local("/api/devices")).json()) as { devices: unknown[] }).devices).toHaveLength(0);
  });

  it("notices a device removed by another process", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie } = await t.pair();
    expect((await t.lan("/api/wall", cookie)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    writeFileSync(join(t.home, "devices.json"), "[]\n");
    expect((await t.lan("/api/wall", cookie)).status).toBe(401);
  });

  it("keeps paired devices when sharing is turned off and on again", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie } = await t.pair();
    await t.share(false);
    await t.share(true);
    expect((await t.lan("/api/wall", cookie)).status).toBe(200);
  });

  it("refuses the owner-only routes on the network, even for a paired device", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie } = await t.pair();
    for (const [path, body] of [["/api/stop", {}], ["/api/settings/personal", { patch: { shareOnNetwork: false } }], ["/api/home/import", {}], ["/api/devices/pair", {}], ["/api/devices/remove", { id: "x" }]] as const) {
      expect((await t.lanWrite(path, cookie, body)).status, path).toBe(403);
      expect((await t.lan(path, undefined, { method: "POST", body })).status, `${path} unpaired`).toBe(403);
    }
    expect((await t.lan("/api/devices", cookie)).status).toBe(403);
    expect((await t.lan("/api/devices")).status).toBe(403);
    // still sharing, and still one device
    expect(((await (await t.local("/api/devices")).json()) as { sharing: boolean; devices: unknown[] }).devices).toHaveLength(1);
    expect(t.server.lanPort).not.toBeNull();
  });

  it("lets a paired device make a Wall by name and open only the Walls on the home page", async () => {
    const t = await setup();
    await t.share(true);
    const { cookie } = await t.pair();
    expect((await t.lanWrite("/api/home/new", cookie, { name: "Elsewhere", path: join(t.dir, "x", "Elsewhere.wallmap") })).status).toBe(403);
    expect((await t.lanWrite("/api/home/open", cookie, { path: join(t.dir, "not-listed.wallmap") })).status).toBe(403);
    const other = join(t.dir, "walls", "Other.wallmap");
    mkdirSync(join(t.dir, "walls"), { recursive: true });
    Wall.create(other, "Other", "cli").close();
    expect((await t.lanWrite("/api/home/open", cookie, { path: other })).status).toBe(200);
    expect((await t.lanWrite("/api/home/open", cookie, { path: t.wallPath })).status).toBe(200);
    expect((await t.lanWrite("/api/home/new", cookie, { name: "Made by phone" })).status).toBe(200);
    expect(await Promise.resolve(closeLater(Wall.open(join(t.dir, "walls", "Made by phone.wallmap"), "cli")).name)).toBe("Made by phone");
  });

  it("announces a devices event when someone pairs", async () => {
    const t = await setup();
    await t.share(true);
    const seen = new Promise<boolean>((done) => {
      const req = request({ host: "127.0.0.1", port: t.server.port, path: "/api/events", headers: { host: `127.0.0.1:${t.server.port}` }, agent: false }, (res) => {
        let text = "";
        res.on("data", (c: Buffer) => {
          text += c.toString();
          if (text.includes("event: devices")) {
            req.destroy();
            done(true);
          }
        });
      });
      req.on("error", () => {});
      req.end();
      setTimeout(() => done(false), 4000);
    });
    await new Promise((r) => setTimeout(r, 100));
    await t.pair();
    expect(await seen).toBe(true);
  });
});
