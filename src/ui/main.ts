// The Wall view: state, pointer and keyboard handling, and talking to the server. Drawing is draw.ts.
import { get, post, upload } from "./api.js";
import { mountArrange } from "./arrangeMenu.js";
import { fit, lerp, pan, toWorld, zoomAt, type Camera } from "./camera.js";
import { mountCoffee } from "./coffee.js";
import { draw, type View } from "./draw.js";
import { CAPTION_STRIP, boundsOf, centre, distanceToSegment, edgePoint, hiddenImages, hitCorner, hitImage, hitSide, overlaps, resizeBox, shownAs, type Box, type Corner, type SceneData, type SceneImage } from "./geometry.js";
import { openHome } from "./home.js";
import { openManage, stopWallmap } from "./manage.js";
import { mountMoreMenu } from "./moreMenu.js";
import { createClips } from "./moving.js";
import { createPanel, type Op } from "./panel.js";
import { showPair } from "./pair.js";
import { motionOn, newImageSize, prefs, remember, type WallPrefs, type PersonalPrefs } from "./prefs.js";
import { chooseTab, currentTab, openSheet, type SettingsPayload, type Value } from "./settings.js";
import { mountSheet } from "./sheet.js";
import { colourBlindSafe, DARK, LIGHT, resolveTheme, type Palette, type ThemeChoice } from "./theme.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const ctx = canvas.getContext("2d")!;
const stage = $("stage");
const tools = $("tools");
const editor = $<HTMLInputElement>("editor");
const toastEl = $("toast");
const homeEl = $("home");
const settingsEl = $("settings");
const manageEl = $("manage");
const dark = matchMedia("(prefers-color-scheme: dark)");
let palette: Palette = LIGHT;
let pulse: { id: number; start: number } | null = null;
const PULSE_MS = 1600;

let scene: SceneData | null = null;
let byId = new Map<number, SceneImage>();
let camera: Camera = { x: -300, y: -200, scale: 1 };
let selection = new Set<number>();
let selectedLink: number | null = null;
let hover: number | null = null;
let linkDrag: { from: number; x: number; y: number; over: number | null } | null = null;
let marquee: Box | null = null;
let spaceHeld = false;
let width = 0;
let height = 0;
let dpr = 1;
let loadingScene = 0;
let pendingSelect: number[] | null = null;
let lastPointerWorld: [number, number] = [0, 0];

const MIN_SCALE = 0.02;
const MAX_SCALE = 4;
const MIN_SIDE = 16;

// ---- pictures: fetched once, kept as small bitmaps

const pictures = new Map<string, CanvasImageSource | "loading" | "failed">();
// moving pictures (animated GIF and WebP, video) are clips that give the current frame (moving.ts)
const clips = createClips(() => prefs.personal.movingImages, () => requestDraw());
const drawnClips = new Set<string>();
let samples = new Map<number, SceneImage>();
function pictureFor(id: number): CanvasImageSource | undefined {
  const key = `${scene?.key}:${id}`;
  const sample = samples.get(id);
  if (sample?.moving) {
    drawnClips.add(key);
    const clip = clips.get(key, id, sample.moving, { w: sample.pw, h: sample.ph });
    if (!clip.failed()) return clip.frame(performance.now());
    // a clip that could not be decoded falls back to the still the browser can make of it
  }
  const have = pictures.get(key);
  if (have && have !== "loading" && have !== "failed") return have;
  if (!have) {
    pictures.set(key, "loading");
    void (async () => {
      try {
        const blob = await (await fetch(`/api/picture/${id}`)).blob();
        const longest = Math.max(sample?.pw ?? 640, sample?.ph ?? 640);
        const k = Math.min(1, 640 / longest);
        let bitmap: CanvasImageSource;
        try {
          bitmap = await createImageBitmap(blob, { resizeWidth: Math.max(1, Math.round((sample?.pw ?? 640) * k)), resizeHeight: Math.max(1, Math.round((sample?.ph ?? 640) * k)), resizeQuality: "medium" });
        } catch {
          bitmap = await createImageBitmap(blob);
        }
        pictures.set(key, bitmap);
      } catch {
        pictures.set(key, "failed");
      }
      requestDraw();
    })();
  }
  return undefined;
}

// ---- drawing

let drawQueued = false;
function requestDraw(): void {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    paint();
  });
}

function paint(): void {
  if (!scene) return;
  const age = pulse ? performance.now() - pulse.start : 0;
  if (pulse && age >= PULSE_MS) pulse = null;
  const opts = { showCaptions: prefs.personal.showCaptions, showLinkLabels: prefs.personal.showLinkLabels, drawLinks: prefs.wall.drawLinks, placeholderPalette: prefs.wall.placeholderPalette, colourBlind: prefs.personal.colourBlindPalette };
  const view: View = { scene, byId, camera, selection, selectedLink, hover, linkDrag, marquee, palette, opts, pulse: pulse ? { id: pulse.id, t: age / PULSE_MS } : null, picture: pictureFor, width, height, dpr };
  drawnClips.clear();
  draw(ctx, view);
  // a moving Image on screen that is playing keeps the page drawing; otherwise it stays idle
  if (clips.settle(drawnClips)) requestDraw();
  $("hud").textContent = `${Math.round(camera.scale * 100)}%`;
  if (pulse) requestDraw();
  rememberView();
}

/** The resize arrow for a corner handle: diagonal one way for nw/se, the other for ne/sw. */
const resizeCursor = (c: Corner): string => (c === "nw" || c === "se" ? "nwse-resize" : "nesw-resize");

function resize(): void {
  const r = stage.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  width = Math.max(1, Math.round(r.width));
  height = Math.max(1, Math.round(r.height));
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  requestDraw();
}
new ResizeObserver(resize).observe(stage);
dark.addEventListener("change", () => applyTheme());

// ---- camera

let animation = 0;
function animateTo(target: Camera, ms = 320): void {
  if (!motionOn()) {
    animation++;
    camera = target;
    requestDraw();
    return;
  }
  const from = camera;
  const start = performance.now();
  const id = ++animation;
  const step = (now: number) => {
    if (id !== animation) return;
    const t = Math.min(1, (now - start) / ms);
    const e = 1 - Math.pow(1 - t, 3);
    camera = lerp(from, target, e, width, height);
    requestDraw();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function fitCamera(): Camera {
  if (!scene) return camera;
  const hidden = hiddenImages(scene);
  const b = boundsOf(scene.images.filter((i) => !hidden.has(i.id)));
  if (!b) return { x: -width / 2, y: -height / 2, scale: 1 };
  return fit(b, width, height, 90, 1.2);
}

// ---- loading the Wall

async function loadScene(first = false): Promise<void> {
  const ticket = ++loadingScene;
  let next: SceneData;
  try {
    next = await get<SceneData>("/api/wall");
  } catch (e) {
    if ((e as { status?: number }).status === 409) {
      await showHome();
      return;
    }
    toast((e as Error).message, true);
    return;
  }
  if (ticket !== loadingScene) return;
  const changedWall = !scene || scene.key !== next.key;
  if (changedWall) {
    pictures.clear();
    clips.clear();
    selection = new Set();
    selectedLink = null;
    adding = false;
    findEl.value = "";
    found = [];
    foundLinks = [];
  }
  scene = next;
  scene.images.sort((a, b) => a.z - b.z || a.id - b.id);
  byId = new Map(scene.images.map((i) => [i.id, i]));
  samples = new Map();
  for (const i of scene.images) if (i.pictureId !== null && !samples.has(i.pictureId)) samples.set(i.pictureId, i);
  prefs.wall = { ...prefs.wall, ...(scene as unknown as { settings: WallPrefs }).settings };
  if (pendingSelect) {
    selection = new Set(pendingSelect.filter((id) => byId.has(id)));
    selectedLink = null;
    pendingSelect = null;
  } else selection = new Set([...selection].filter((id) => byId.has(id)));
  if (selectedLink !== null && !scene.links.some((l) => l.id === selectedLink)) selectedLink = null;
  if (changedWall || first) camera = startCamera();
  $("name").textContent = scene.name;
  document.title = `${scene.name} - Wallmap`;
  $("counts").textContent = `${scene.images.length} Images, ${scene.links.length} Links, ${scene.stacks.length} Stacks`;
  document.body.classList.remove("home");
  homeEl.classList.remove("open");
  $("empty").classList.toggle("show", scene.images.length === 0);
  $("hint").style.display = scene.images.length === 0 ? "none" : "";
  renderTools();
  panel.render();
  settingsSheet?.refresh();
  manageSheet?.refresh();
  requestDraw();
}

/** Where the camera starts on a Wall: its last view when the personal setting asks for that, else the whole Wall. */
function startCamera(): Camera {
  if (prefs.personal.zoomOnOpen === "last" && scene) {
    try {
      const saved = JSON.parse(remember.get(`wallmap-view:${scene.path}`, "null")) as Camera | null;
      if (saved && [saved.x, saved.y, saved.scale].every(Number.isFinite) && saved.scale > 0) return saved;
    } catch {
      // no usable view saved
    }
  }
  return fitCamera();
}

let viewTimer = 0;
let lastSaved = "";
/** Remembers where the user last looked on this Wall (used when "Zoom on open" is "Last view"). */
function rememberView(): void {
  if (!scene) return;
  const path = scene.path;
  clearTimeout(viewTimer);
  viewTimer = window.setTimeout(() => {
    const v = JSON.stringify({ x: Math.round(camera.x), y: Math.round(camera.y), scale: Math.round(camera.scale * 1000) / 1000 });
    if (v !== lastSaved) {
      lastSaved = v;
      remember.set(`wallmap-view:${path}`, v);
    }
  }, 400);
}

function closeSheets(): void {
  settingsSheet?.close();
  manageSheet?.close();
}

async function showHome(): Promise<void> {
  scene = null;
  closeSheets();
  document.body.classList.add("home");
  $("name").textContent = "Wallmap";
  $("counts").textContent = "";
  document.title = "Wallmap";
  tools.hidden = true;
  $("empty").classList.remove("show");
  selection = new Set();
  selectedLink = null;
  panel.render(true);
  syncPanel();
  homeCurrent = await get<{ current: string }>("/api/home").then((h) => h.current).catch(() => "");
  const haveWall = !!homeCurrent;
  await openHome(homeEl, {
    switched: () => {
      history.replaceState(null, "", location.pathname);
      void loadScene(true);
    },
    back: haveWall
      ? () => {
          history.replaceState(null, "", location.pathname);
          void loadScene();
        }
      : undefined,
    stop: () => void stopNow(),
  });
}

async function stopNow(): Promise<void> {
  if (await stopWallmap()) $("stopped").classList.add("show");
  else toast("Wallmap could not be stopped from here. Press Ctrl+C where it runs.", true);
}

// ---- writes

async function send(ops: Op[], summary?: string | { select?: number[]; note?: string } | undefined, select?: "result" | number[]): Promise<boolean> {
  let note: string | undefined;
  if (summary && typeof summary === "object") {
    select = summary.select;
    note = summary.note;
    summary = undefined;
  }
  let ok = true;
  try {
    const r = await post<{ ids: number[] }>("/api/ops", { ops, summary });
    if (select === "result") pendingSelect = r.ids;
    else if (select) pendingSelect = select;
  } catch (e) {
    ok = false;
    toast((e as Error).message, true);
  }
  await loadScene();
  if (ok && note) {
    if (panelEl.classList.contains("open")) panel.note(note);
    else toast(note, false, true);
  }
  return ok;
}

async function doHistory(kind: "undo" | "redo"): Promise<string> {
  let said = "";
  try {
    const r = await post<{ summary: string }>(`/api/${kind}`);
    said = `${kind === "undo" ? "Undid" : "Redid"}: ${r.summary}`;
    toast(said);
  } catch (e) {
    said = (e as Error).message;
    toast(said, true);
  }
  await loadScene();
  return said;
}

let toastTimer = 0;
function toast(text: string, error = false, undo = false): void {
  toastEl.textContent = text;
  toastEl.className = error ? "error" : "";
  if (undo) {
    const b = document.createElement("button");
    b.className = "btn small";
    b.textContent = "Undo";
    b.style.marginLeft = "10px";
    b.addEventListener("click", () => {
      toastEl.style.display = "none";
      void doHistory("undo");
    });
    toastEl.append(b);
  }
  toastEl.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.style.display = "none"), error ? 5000 : undo ? 7000 : 2500);
}

/** A free place near a point for a new Image of this size, so new ones do not sit exactly on old ones. */
function freePlace(cx: number, cy: number, w: number, h: number): [number, number] {
  let x = cx - w / 2;
  let y = cy - h / 2;
  for (let n = 0; n < 30 && scene?.images.some((i) => Math.abs(i.x - x) < 8 && Math.abs(i.y - y) < 8); n++) {
    x += 28;
    y += 28;
  }
  return [Math.round(x), Math.round(y)];
}

function viewCentre(): [number, number] {
  return toWorld(camera, width / 2, height / 2);
}

async function addPlaceholder(caption: string, at?: [number, number]): Promise<void> {
  const text = caption.trim();
  if (!text) return;
  const [cx, cy] = at ?? viewCentre();
  const [w, h] = newImageSize();
  const [x, y] = freePlace(cx, cy, w, h);
  await send([{ op: "add_image", caption: text, x, y, width: w, height: h }], undefined, "result");
}

/** A picture, or an MP4 or WebM video. */
const isMedia = (f: File) => f.type.startsWith("image/") || f.type === "video/mp4" || f.type === "video/webm";
const isVideo = (f: File) => f.type.startsWith("video/");
/** Tells the server a video is coming, so it allows the bigger size (the server then checks it against its own cap). */
const mediaHeader = (f: File): Record<string, string> => (isVideo(f) ? { "x-wallmap-media": f.type } : {});

/** For a video: the size the browser reads from it, sent along in case the server cannot read it from the file's header. */
async function sizeQuery(f: File): Promise<string> {
  if (!isVideo(f)) return "";
  const url = URL.createObjectURL(f);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    const size = await new Promise<[number, number] | null>((done) => {
      const timer = window.setTimeout(() => done(null), 4000);
      v.onloadedmetadata = () => {
        window.clearTimeout(timer);
        done(v.videoWidth > 0 && v.videoHeight > 0 ? [v.videoWidth, v.videoHeight] : null);
      };
      v.onerror = () => {
        window.clearTimeout(timer);
        done(null);
      };
      v.src = url;
    });
    return size ? `&width=${size[0]}&height=${size[1]}` : "";
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function addFiles(files: File[], at?: [number, number]): Promise<void> {
  let [cx, cy] = at ?? viewCentre();
  const made: number[] = [];
  for (const f of files) {
    if (!isMedia(f)) continue;
    try {
      const [x, y] = freePlace(cx, cy, 240, 180);
      const caption = f.name.replace(/\.[^.]+$/, "");
      const r = await upload<{ id: number }>(`/api/upload?x=${x}&y=${y}&caption=${encodeURIComponent(caption)}${await sizeQuery(f)}`, f, mediaHeader(f));
      made.push(r.id);
      cx += 260;
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  if (made.length) {
    pendingSelect = made;
    await loadScene();
  }
}

async function uploadPicture(id: number, f: File): Promise<void> {
  try {
    await upload(`/api/upload?image=${id}${await sizeQuery(f)}`, f, mediaHeader(f));
    pictures.clear();
    clips.clear();
    pendingSelect = [id];
    await loadScene();
    panel.note("Saved.");
  } catch (e) {
    toast((e as Error).message, true);
  }
}

async function addUrl(url: string, at?: [number, number]): Promise<void> {
  const [cx, cy] = at ?? viewCentre();
  const [x, y] = freePlace(cx, cy, 240, 180);
  toast("Downloading the picture…");
  let caption = "";
  try {
    caption = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
  } catch {
    // no name
  }
  await send([{ op: "add_image", url, x, y, caption }], undefined, "result");
}

const isUrl = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());

// ---- hit testing

function worldOf(e: { clientX: number; clientY: number }): [number, number] {
  const r = canvas.getBoundingClientRect();
  return toWorld(camera, e.clientX - r.left, e.clientY - r.top);
}

function screenOf(wx: number, wy: number): [number, number] {
  return [(wx - camera.x) * camera.scale, (wy - camera.y) * camera.scale];
}

function hitLinkAt(wx: number, wy: number): number | null {
  if (!scene) return null;
  const reach = 7 / camera.scale;
  let best: number | null = null;
  let bestD = reach;
  for (const l of scene.links) {
    const a = shownAs(scene, byId, l.from);
    const b = shownAs(scene, byId, l.to);
    if (!a || !b || a.id === b.id) continue;
    const s = edgePoint(a, centre(b));
    const e = edgePoint(b, centre(a));
    const d = distanceToSegment(wx, wy, s[0], s[1], e[0], e[1]);
    if (d < bestD) {
      bestD = d;
      best = l.id;
    }
  }
  return best;
}

function shown(): SceneImage[] {
  if (!scene) return [];
  const hidden = hiddenImages(scene);
  return scene.images.filter((i) => !hidden.has(i.id));
}

const hitAt = (wx: number, wy: number) => (scene ? hitImage(scene.images, hiddenImages(scene), wx, wy) : undefined);

/** The Images that move together with the selection: every member of a selected Image's Stack. */
function moveSet(): number[] {
  if (!scene) return [];
  const ids = new Set(selection);
  for (const id of selection) {
    const st = scene.stacks.find((s) => s.id === byId.get(id)?.stackId);
    if (st) for (const m of st.members) ids.add(m);
  }
  return [...ids];
}

// ---- pointer

type Drag =
  | { kind: "pan"; moved: boolean; sx: number; sy: number }
  | { kind: "press"; id: number; sx: number; sy: number; shift: boolean; wasSelected: boolean; before: Set<number> }
  | { kind: "move"; ids: number[]; orig: Map<number, [number, number]>; wx: number; wy: number; moved: boolean; before: Set<number> }
  | { kind: "resize"; id: number; corner: Corner; orig: Box; free: boolean }
  | { kind: "link"; from: number }
  | { kind: "marquee"; wx: number; wy: number };

let drag: Drag | null = null;
const pointers = new Map<number, { x: number; y: number }>();
let pinch: { dist: number; mx: number; my: number } | null = null;

/** How far (screen px) from a resize corner or Link handle still counts as on it: a finger needs 28 px of touch area. */
const reachFor = (e: PointerEvent): number => (e.pointerType === "touch" || e.pointerType === "pen" ? 14 : 9);

/** Ends a drag without saving it: Images go back where they were, a half-made Link and a marquee disappear. */
function cancelDrag(): void {
  const d = drag;
  drag = null;
  marquee = null;
  linkDrag = null;
  if (d?.kind === "move") {
    for (const [id, o] of d.orig) {
      const i = byId.get(id);
      if (i) [i.x, i.y] = o;
    }
    selection = new Set([...d.before].filter((id) => byId.has(id)));
    renderTools();
  } else if (d?.kind === "resize") {
    Object.assign(byId.get(d.id) ?? {}, d.orig);
  } else if (d?.kind === "press") {
    selection = new Set([...d.before].filter((id) => byId.has(id)));
    renderTools();
  }
  requestDraw();
}

canvas.addEventListener("pointerdown", (e) => {
  closeEditor(true);
  canvas.focus();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!scene) return;
  if (pointers.size === 2) {
    // a second finger turns whatever the first one began (moving or resizing an Image, a Link, a marquee) into a pinch and
    // two-finger pan: put the Image back and drop the half-made Link, so nothing is saved
    cancelDrag();
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    return;
  }
  if (pointers.size > 2) return;
  const [wx, wy] = worldOf(e);
  lastPointerWorld = [wx, wy];
  if (e.button === 1 || (e.button === 0 && spaceHeld)) {
    drag = { kind: "pan", moved: true, sx: e.clientX, sy: e.clientY };
    canvas.style.cursor = "grabbing";
    return;
  }
  if (e.button !== 0) return;
  const reach = reachFor(e) / camera.scale;
  const single = selection.size === 1 ? byId.get([...selection][0]!) : undefined;
  if (single) {
    const corner = hitCorner(single, wx, wy, reach);
    if (corner) {
      drag = { kind: "resize", id: single.id, corner, orig: { x: single.x, y: single.y, w: single.w, h: single.h }, free: e.shiftKey };
      canvas.style.cursor = resizeCursor(corner);
      return;
    }
  }
  const handled = single ?? (hover !== null ? byId.get(hover) : undefined);
  if (handled && hitSide(handled, wx, wy, reach)) {
    drag = { kind: "link", from: handled.id };
    linkDrag = { from: handled.id, x: wx, y: wy, over: null };
    return;
  }
  const hit = hitAt(wx, wy);
  if (hit) {
    selectedLink = null;
    drag = { kind: "press", id: hit.id, sx: e.clientX, sy: e.clientY, shift: e.shiftKey || e.ctrlKey || e.metaKey, wasSelected: selection.has(hit.id), before: new Set(selection) };
    if (!selection.has(hit.id) && !(e.shiftKey || e.ctrlKey || e.metaKey)) selection = new Set([hit.id]);
    else if (!selection.has(hit.id)) selection.add(hit.id);
    // the panel and toolbar wait for the release: a click opens them, a drag does not
    requestDraw();
    return;
  }
  const link = hitLinkAt(wx, wy);
  if (link !== null) {
    selectedLink = link;
    selection = new Set();
    drag = null;
    renderTools();
    requestDraw();
    return;
  }
  if (e.shiftKey) {
    drag = { kind: "marquee", wx, wy };
    marquee = { x: wx, y: wy, w: 0, h: 0 };
    return;
  }
  drag = { kind: "pan", moved: false, sx: e.clientX, sy: e.clientY };
  canvas.style.cursor = "grabbing";
});

canvas.addEventListener("pointermove", (e) => {
  if (!scene) return;
  const prev = pointers.get(e.pointerId);
  if (prev) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const r = canvas.getBoundingClientRect();
    camera = pan(camera, mx - pinch.mx, my - pinch.my);
    camera = zoomAt(camera, mx - r.left, my - r.top, dist / pinch.dist, MIN_SCALE, MAX_SCALE);
    pinch = { dist, mx, my };
    requestDraw();
    return;
  }
  const [wx, wy] = worldOf(e);
  lastPointerWorld = [wx, wy];
  if (!drag) {
    const h = hitAt(wx, wy);
    const id = h?.id ?? null;
    const reach = reachFor(e) / camera.scale;
    const cand = (selection.size === 1 ? byId.get([...selection][0]!) : undefined) ?? h;
    const corner = cand && selection.has(cand.id) && selection.size === 1 ? hitCorner(cand, wx, wy, reach) : undefined;
    const onSide = cand && hitSide(cand, wx, wy, reach);
    canvas.style.cursor = spaceHeld ? "grab" : corner ? resizeCursor(corner) : onSide ? "crosshair" : id !== null || hitLinkAt(wx, wy) !== null ? "pointer" : "default";
    if (id !== hover) {
      hover = id;
      requestDraw();
    }
    return;
  }
  switch (drag.kind) {
    case "pan":
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
      drag.moved = true;
      camera = pan(camera, e.clientX - drag.sx, e.clientY - drag.sy);
      drag.sx = e.clientX;
      drag.sy = e.clientY;
      break;
    case "press": {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      const ids = moveSet();
      const [sx, sy] = worldOf({ clientX: drag.sx, clientY: drag.sy });
      drag = { kind: "move", ids, orig: new Map(ids.map((id) => [id, [byId.get(id)!.x, byId.get(id)!.y]])), wx: sx, wy: sy, moved: false, before: drag.before };
      applyMove(drag, wx, wy);
      break;
    }
    case "move":
      applyMove(drag, wx, wy);
      break;
    case "resize": {
      const box = resizeBox(drag.orig, drag.corner, wx, wy, e.shiftKey || drag.free, MIN_SIDE);
      Object.assign(byId.get(drag.id)!, box);
      break;
    }
    case "link": {
      const over = hitAt(wx, wy);
      linkDrag = { from: drag.from, x: wx, y: wy, over: over && over.id !== drag.from ? over.id : null };
      break;
    }
    case "marquee":
      marquee = { x: Math.min(drag.wx, wx), y: Math.min(drag.wy, wy), w: Math.abs(wx - drag.wx), h: Math.abs(wy - drag.wy) };
      break;
  }
  requestDraw();
});

function applyMove(d: Extract<Drag, { kind: "move" }>, wx: number, wy: number): void {
  d.moved = true;
  const dx = wx - d.wx;
  const dy = wy - d.wy;
  for (const id of d.ids) {
    const o = d.orig.get(id)!;
    const i = byId.get(id)!;
    i.x = o[0] + dx;
    i.y = o[1] + dy;
  }
}

function endPointer(e: PointerEvent): void {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  const d = drag;
  drag = null;
  canvas.style.cursor = spaceHeld ? "grab" : "default";
  if (!d || !scene) return;
  const [wx, wy] = worldOf(e);
  switch (d.kind) {
    case "pan":
      if (!d.moved && (selection.size > 0 || selectedLink !== null)) {
        selection = new Set();
        selectedLink = null;
        renderTools();
      }
      break;
    case "press":
      // a click without dragging: a plain click on an already selected Image keeps just that one
      if (d.wasSelected && !d.shift && selection.size > 1) selection = new Set([d.id]);
      else if (d.wasSelected && d.shift) selection.delete(d.id);
      renderTools();
      break;
    case "move":
      if (d.moved) {
        const a = d.orig.get(d.ids[0]!)!;
        const i = byId.get(d.ids[0]!)!;
        const dx = Math.round((i.x - a[0]) * 10) / 10;
        const dy = Math.round((i.y - a[1]) * 10) / 10;
        void send([{ op: "move", images: [...selection], dx, dy }]);
      }
      // dragging moves an Image without selecting it: what was selected before stays selected
      selection = new Set([...d.before].filter((id) => byId.has(id)));
      renderTools();
      requestDraw();
      break;
    case "resize": {
      const i = byId.get(d.id)!;
      const r = (n: number) => Math.round(n * 10) / 10;
      void send([{ op: "place", image: d.id, x: r(i.x), y: r(i.y), width: r(i.w), height: r(i.h) }]);
      break;
    }
    case "link": {
      const over = hitAt(wx, wy);
      linkDrag = null;
      if (over && over.id !== d.from) {
        void send([{ op: "link", from: d.from, to: over.id }]).then(() => {
          const created = scene?.links.find((l) => l.from === d.from && l.to === over.id);
          if (created) {
            selectedLink = created.id;
            selection = new Set();
            renderTools();
            requestDraw();
          }
        });
      }
      break;
    }
    case "marquee": {
      const m = marquee;
      marquee = null;
      if (m) selection = new Set(shown().filter((i) => overlaps(i, m)).map((i) => i.id));
      selectedLink = null;
      renderTools();
      break;
    }
  }
  requestDraw();
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
canvas.addEventListener("pointerleave", () => {
  if (!drag && hover !== null) {
    hover = null;
    requestDraw();
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    animation++;
    camera = zoomAt(camera, e.clientX - r.left, e.clientY - r.top, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0016)), MIN_SCALE, MAX_SCALE);
    requestDraw();
  },
  { passive: false },
);

canvas.addEventListener("dblclick", (e) => {
  if (!scene) return;
  const [wx, wy] = worldOf(e);
  const hit = hitAt(wx, wy);
  if (hit) {
    editCaption(hit);
    return;
  }
  const link = hitLinkAt(wx, wy);
  if (link !== null) {
    editLinkLabel(link);
    return;
  }
  const [sx, sy] = screenOf(wx, wy);
  openEditor(sx - 100, sy - 18, 200, "", "Caption for a new Placeholder Image", (t) => void addPlaceholder(t, [wx, wy]));
});

// ---- the one-line editor

let editorDone: ((text: string) => void) | null = null;
function openEditor(left: number, top: number, w: number, initial: string, placeholder: string, done: (text: string) => void): void {
  closeEditor(true);
  editor.style.display = "block";
  editor.style.left = `${Math.max(4, Math.min(width - 60, left))}px`;
  editor.style.top = `${Math.max(4, top)}px`;
  editor.style.width = `${Math.max(140, w)}px`;
  editor.placeholder = placeholder;
  editor.value = initial;
  editorDone = done;
  editor.focus();
  editor.select();
}
function closeEditor(commit: boolean): void {
  const done = editorDone;
  editorDone = null;
  if (!done) return;
  editor.style.display = "none";
  if (commit) done(editor.value);
}
editor.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter") {
    closeEditor(true);
    canvas.focus();
  } else if (e.key === "Escape") {
    closeEditor(false);
    canvas.focus();
  }
});
editor.addEventListener("blur", () => closeEditor(true));

function editCaption(i: SceneImage): void {
  const [sx, sy] = screenOf(i.x, i.y);
  const placeholder = i.pictureId === null;
  const w = i.w * camera.scale;
  const top = placeholder ? sy + (i.h * camera.scale) / 2 - 18 : sy + i.h * camera.scale + 2;
  openEditor(sx + w / 2 - Math.max(140, w) / 2, top, w, i.caption, "Caption", (text) => {
    if (text.trim() !== i.caption || (placeholder && !text.trim())) {
      if (placeholder && !text.trim()) return;
      void send([{ op: "caption", image: i.id, caption: text }]);
    }
  });
}

function editLinkLabel(id: number): void {
  const l = scene?.links.find((x) => x.id === id);
  const a = l && scene ? shownAs(scene, byId, l.from) : undefined;
  const b = l && scene ? shownAs(scene, byId, l.to) : undefined;
  if (!l || !a || !b) return;
  const s = edgePoint(a, centre(b));
  const t = edgePoint(b, centre(a));
  const [sx, sy] = screenOf((s[0] + t[0]) / 2, (s[1] + t[1]) / 2);
  selectedLink = id;
  openEditor(sx - 80, sy - 18, 160, l.label, "Label for this Link", (text) => {
    if (text.trim() !== l.label) void send([{ op: "update_link", link: id, label: text }]);
  });
}

function askName(prompt: string, initial: string, done: (t: string) => void): void {
  openEditor(width / 2 - 110, 70, 220, initial, prompt, done);
}

// ---- toolbar

function renderTools(): void {
  if (!scene) return;
  const sel = [...selection].map((id) => byId.get(id)).filter((i): i is SceneImage => !!i);
  const stacks = new Set(sel.map((i) => i.stackId).filter((s): s is number => s !== null));
  const stack = stacks.size === 1 ? scene.stacks.find((s) => s.id === [...stacks][0]) : undefined;
  const btn = (act: string, label: string, enabled = true, title = "") => `<button class="btn" type="button" data-act="${act}" ${enabled ? "" : "disabled"} title="${title}">${label}</button>`;
  ($("undobtn") as HTMLButtonElement).disabled = !scene.canUndo;
  ($("redobtn") as HTMLButtonElement).disabled = !scene.canRedo;
  const parts: string[] = [];
  if (sel.length > 0) {
    parts.push(btn("front", "To front", true, "]"), btn("back", "To back", true, "["));
    if (sel.length >= 2 && stacks.size === 0) parts.push(btn("stack", "Make Stack", true, "Ctrl+G"));
    if (stack) parts.push(btn(stack.fanned ? "gather" : "fan", stack.fanned ? "Gather" : "Fan out"), btn("unstack", "Take out of Stack"));
    parts.push(btn("delete", "Delete", true, "Delete"));
  } else if (selectedLink !== null) {
    parts.push(btn("label", "Label"), btn("deletelink", "Delete Link", true, "Delete"));
  }
  tools.innerHTML = parts.join("");
  tools.hidden = parts.length === 0;
  panel.render();
  syncPanel();
}

tools.addEventListener("click", (e) => {
  const act = (e.target as HTMLElement).closest("button")?.dataset.act;
  if (act) void runAction(act);
});

async function runAction(act: string): Promise<unknown> {
  if (!scene) return;
  const ids = [...selection];
  switch (act) {
    case "undo":
      return doHistory("undo");
    case "redo":
      return doHistory("redo");
    case "fit":
      return animateTo(fitCamera());
    case "front":
    case "back":
      return send([{ op: "order", images: ids, position: act }]);
    case "delete":
      return ids.length ? send([{ op: "remove", images: ids }]) : undefined;
    case "deletelink": {
      const l = scene.links.find((x) => x.id === selectedLink);
      if (l) {
        selectedLink = null;
        return send([{ op: "unlink", from: l.from, to: l.to }]);
      }
      return;
    }
    case "label":
      return selectedLink !== null ? editLinkLabel(selectedLink) : undefined;
    case "stack":
      if (ids.length < 2) return;
      return askName("Name of the Stack", `Stack ${scene.stacks.length + 1}`, (name) => {
        if (name.trim()) void send([{ op: "stack_create", name: name.trim(), images: ids }]);
      });
    case "fan":
    case "gather":
    case "unstack": {
      const sid = byId.get(ids[0]!)?.stackId;
      const stack = scene.stacks.find((s) => s.id === sid);
      if (!stack) return;
      return send([act === "unstack" ? { op: "stack_remove", images: ids } : { op: act === "fan" ? "stack_fan" : "stack_gather", stack: stack.id }]);
    }
  }
}

// ---- keyboard

window.addEventListener("keydown", (e) => {
  const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "k") {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (inField) return;
  if (!mod && !e.altKey && e.key === ",") {
    e.preventDefault();
    toggleSettings();
    return;
  }
  if (!scene) return;
  if (!mod && !e.altKey && e.key === "/") {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (e.key === " ") {
    spaceHeld = true;
    canvas.style.cursor = "grab";
    e.preventDefault();
    return;
  }
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    void doHistory(e.shiftKey ? "redo" : "undo");
  } else if (mod && e.key.toLowerCase() === "y") {
    e.preventDefault();
    void doHistory("redo");
  } else if (mod && e.key.toLowerCase() === "a") {
    e.preventDefault();
    selection = new Set(shown().map((i) => i.id));
    renderTools();
    requestDraw();
  } else if (mod && e.key.toLowerCase() === "g") {
    e.preventDefault();
    void runAction("stack");
  } else if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    void runAction(selectedLink !== null && selection.size === 0 ? "deletelink" : "delete");
  } else if (e.key === "Escape") {
    selection = new Set();
    selectedLink = null;
    adding = false;
    renderTools();
    requestDraw();
  } else if (e.key === "Enter" && selection.size === 1) {
    editCaption(byId.get([...selection][0]!)!);
  } else if (e.key === "Enter" && selectedLink !== null) {
    editLinkLabel(selectedLink);
  } else if (!mod && e.key.toLowerCase() === "f") void runAction("fit");
  else if (!mod && (e.key === "+" || e.key === "=")) zoomBy(1.25);
  else if (!mod && e.key === "-") zoomBy(1 / 1.25);
  else if (e.key === "]") void runAction("front");
  else if (e.key === "[") void runAction("back");
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") {
    spaceHeld = false;
    canvas.style.cursor = "default";
  }
});

// ---- adding: typing, picking, pasting, dropping

const isUrlText = (t: string) => isUrl(t);
const submitFirst = () => {
  const box = $<HTMLInputElement>("firstcaption");
  const text = box.value;
  box.value = "";
  if (isUrlText(text)) void addUrl(text);
  else void addPlaceholder(text);
};
$<HTMLInputElement>("firstcaption").addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter") submitFirst();
});
$("firstadd").addEventListener("click", submitFirst);
$<HTMLInputElement>("firstpick").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  void addFiles([...(input.files ?? [])]);
  input.value = "";
});

document.addEventListener("paste", (e) => {
  if (!scene || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  const files = [...(e.clipboardData?.files ?? [])].filter(isMedia);
  if (files.length) {
    e.preventDefault();
    void addFiles(files, lastPointerWorld);
    return;
  }
  const text = e.clipboardData?.getData("text/plain")?.trim();
  if (!text) return;
  e.preventDefault();
  if (isUrl(text)) void addUrl(text, lastPointerWorld);
  else void addPlaceholder(text.split(/\r?\n/)[0]!.slice(0, 200), lastPointerWorld);
});

const dropEl = $("drop");
stage.addEventListener("dragover", (e) => {
  if (!scene) return;
  e.preventDefault();
  dropEl.style.display = "flex";
});
stage.addEventListener("dragleave", (e) => {
  if (e.target === stage || e.target === dropEl || e.target === canvas) dropEl.style.display = "none";
});
stage.addEventListener("drop", (e) => {
  e.preventDefault();
  dropEl.style.display = "none";
  if (!scene) return;
  const at = worldOf(e);
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) {
    void addFiles(files, at);
    return;
  }
  const url = (e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "").split(/\r?\n/).find((l) => isUrl(l));
  if (url) void addUrl(url.trim(), at);
});

// ---- the panel, the sheets and the header

let adding = false;
const panelEl = $("panel");
const panel = createPanel(panelEl, {
  scene: () => scene,
  selection: () => [...selection].sort((a, b) => a - b),
  selectedLink: () => selectedLink,
  adding: () => adding,
  send: (ops, opts) => send(ops, opts),
  uploadPicture,
  moving: {
    isPlaying: (pictureId) => clips.isPlaying(`${scene?.key}:${pictureId}`),
    toggle: (pictureId) => {
      clips.toggle(`${scene?.key}:${pictureId}`, pictureId);
      panel.render(true);
    },
  },
  addFiles: (files) => addFiles(files),
  addPlaceholder: (text) => addPlaceholder(text),
  undo: async () => void (await doHistory("undo")),
  deselect: () => {
    selection = new Set();
    selectedLink = null;
    adding = false;
    renderTools();
    requestDraw();
  },
  focusImage: (id) => focusImage(id, false),
  toast,
});

// the side panel can be hidden and shown; the choice is remembered
let panelCollapsed = remember.get("wallmap-panel", "open") === "collapsed";
function syncPanel(): void {
  const has = panelEl.classList.contains("open");
  panelEl.classList.toggle("collapsed", panelCollapsed);
  stage.classList.toggle("panel-has", has);
  stage.classList.toggle("panel-open", has && !panelCollapsed);
  $("panelhandle").textContent = panelCollapsed ? "‹" : "›";
}
$("panelhandle").addEventListener("click", () => {
  panelCollapsed = !panelCollapsed;
  remember.set("wallmap-panel", panelCollapsed ? "collapsed" : "open");
  syncPanel();
});
new MutationObserver(syncPanel).observe(panelEl, { attributes: true, attributeFilter: ["class"] });
// selecting something shows the panel even if it was hidden
let lastSelKey = "";
function revealPanel(): void {
  const key = [...selection].join(",") + "|" + selectedLink;
  if (key !== lastSelKey && (selection.size > 0 || selectedLink !== null) && panelCollapsed) {
    panelCollapsed = false;
    remember.set("wallmap-panel", "open");
    syncPanel();
  }
  lastSelKey = key;
}
// phone width: the panel is a bottom sheet (peek or full; drag down to close), and the header folds into a menu
const sheetMode = matchMedia("(max-width: 600px)");
mountSheet(panelEl, {
  isSheet: () => sheetMode.matches,
  collapse: () => {
    panelCollapsed = true;
    remember.set("wallmap-panel", "collapsed");
    syncPanel();
  },
});
mountMoreMenu();
const baseRender = panel.render;
panel.render = (force?: boolean) => {
  revealPanel();
  baseRender(force);
};

$("addbtn").addEventListener("click", () => {
  selection = new Set();
  selectedLink = null;
  adding = true;
  panelCollapsed = false;
  remember.set("wallmap-panel", "open");
  renderTools();
  requestDraw();
});

// ---- theme and the settings

let cfg: SettingsPayload | null = null;
let settingsSheet: { refresh: () => void; close: () => void } | null = null;
let manageSheet: { refresh: () => void; close: () => void } | null = null;

const ICON = (d: string) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const THEME_ICONS: Record<ThemeChoice, string> = {
  light: ICON('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  dark: ICON('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  auto: ICON('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
};

function applyTheme(): void {
  const choice = prefs.personal.theme as ThemeChoice;
  const mode = resolveTheme(choice, dark.matches);
  const base = mode === "dark" ? DARK : LIGHT;
  palette = prefs.personal.colourBlindPalette ? colourBlindSafe(base, mode === "dark") : base;
  const set = (k: string, v: string) => document.documentElement.style.setProperty(k, v);
  set("--bg", palette.background);
  set("--canvas", palette.canvas);
  set("--surface", palette.surface);
  set("--surface-2", palette.surface2);
  set("--border", palette.border);
  set("--border-strong", palette.borderStrong);
  set("--text", palette.text);
  set("--muted", palette.muted);
  set("--primary", palette.primary);
  set("--on-primary", palette.onPrimary);
  set("--ring", palette.ring);
  set("--gold", palette.gold);
  set("--gold-wash", palette.goldWash);
  set("--success", palette.success);
  set("--warning", palette.warning);
  set("--danger", palette.danger);
  document.documentElement.dataset.mode = mode;
  document.documentElement.style.colorScheme = mode;
  // the theme button shows the current choice as an icon; its title says what a click does
  const nextName = { auto: "light", light: "dark", dark: "follow the system" }[choice];
  const nowName = { auto: "follow the system", light: "light", dark: "dark" }[choice];
  $("theme").innerHTML = THEME_ICONS[choice];
  $("theme").title = `Theme: ${nowName} (click for ${nextName})`;
  remember.set("wallmap-theme", choice);
  requestDraw();
}

/** Puts the personal settings to work: theme, motion, drawing. */
function applyPrefs(): void {
  document.documentElement.classList.toggle("no-motion", prefs.personal.animation === "off" || !motionOn());
  applyTheme();
}

async function loadSettings(): Promise<void> {
  try {
    cfg = await get<SettingsPayload>("/api/settings");
    prefs.personal = { ...prefs.personal, ...(cfg.personal as unknown as PersonalPrefs) };
    clips.syncAll(); // Moving Images may have changed
    if (cfg.wall) prefs.wall = { ...prefs.wall, ...(cfg.wall as unknown as WallPrefs) };
    applyPrefs();
    settingsSheet?.refresh();
  } catch {
    // the page works with the defaults
  }
}

async function savePersonal(key: string, value: Value): Promise<string> {
  try {
    await post("/api/settings/personal", { patch: { [key]: value } });
    await loadSettings();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}
async function saveWall(key: string, value: Value): Promise<string> {
  try {
    await post("/api/settings/wall", { patch: { [key]: value } });
    await loadScene();
    await loadSettings();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}

function openSettings(): void {
  manageSheet?.close();
  remember.set("wallmap-sheet", "settings");
  settingsSheet = openSheet(
    settingsEl,
    {
      get: () => cfg,
      savePersonal,
      saveWall,
      resetPersonal: async () => {
        try {
          await post("/api/settings/personal", { reset: true });
          await loadSettings();
          return "";
        } catch (e) {
          return (e as Error).message;
        }
      },
      resetWall: async () => {
        try {
          await post("/api/settings/wall", { reset: true });
          await loadScene();
          await loadSettings();
          return "";
        } catch (e) {
          return (e as Error).message;
        }
      },
    },
    () => {
      remember.set("wallmap-sheet", "none");
      canvas.focus();
    },
  );
}
function toggleSettings(): void {
  if (settingsEl.classList.contains("open")) settingsSheet?.close();
  else openSettings();
}

function openHistory(): void {
  if (!scene) return;
  settingsSheet?.close();
  remember.set("wallmap-sheet", "history");
  manageSheet = openManage(manageEl, {
    close: () => {
      manageEl.classList.remove("open");
      remember.set("wallmap-sheet", "none");
    },
    stop: () => void stopNow(),
    history: (kind) => doHistory(kind),
    canUndo: () => !!scene?.canUndo,
    canRedo: () => !!scene?.canRedo,
  });
}

$("settingsbtn").addEventListener("click", toggleSettings);
$("managebtn").addEventListener("click", () => (manageEl.classList.contains("open") ? (manageEl.classList.remove("open"), remember.set("wallmap-sheet", "none")) : openHistory()));
$("wallsbtn").addEventListener("click", () => void showHome());
$("fit").addEventListener("click", () => void runAction("fit"));
// the view dock: zoom out and in about the middle of the Wall, or back to 100%
const zoomBy = (k: number) => animateTo(zoomAt(camera, width / 2, height / 2, k, MIN_SCALE, MAX_SCALE), 200);
$("zoomout").addEventListener("click", () => zoomBy(1 / 1.25));
$("zoomin").addEventListener("click", () => zoomBy(1.25));
$("hud").addEventListener("click", () => zoomBy(1 / camera.scale));
// Arrange: the selected Images, or the whole Wall; then the camera glides to show them.
mountArrange($("arrangebox"), $("arrangebtn"), (pattern) => void arrangeImages(pattern));
async function arrangeImages(pattern: string): Promise<void> {
  if (!scene) return;
  const ids = [...selection];
  const ok = await send([{ op: "arrange", images: ids, pattern: pattern as Op["pattern"] }]);
  if (!ok || !scene) return;
  const stacks = new Set(scene.images.filter((i) => selection.has(i.id) && i.stackId !== null).map((i) => i.stackId));
  const shown = ids.length ? new Set(scene.images.filter((i) => selection.has(i.id) || (i.stackId !== null && stacks.has(i.stackId))).map((i) => i.id)) : null;
  const hidden = hiddenImages(scene);
  const b = boundsOf(scene.images.filter((i) => (shown ? shown.has(i.id) : true) && !hidden.has(i.id)));
  const room = ids.length && !panelCollapsed ? panelEl.offsetWidth : 0; // a selection keeps the side panel open on the right
  if (b) animateTo(fit(b, Math.max(200, width - room), height, 90, 1.2));
}
$("undobtn").addEventListener("click", () => void runAction("undo"));
$("redobtn").addEventListener("click", () => void runAction("redo"));

// The tip in the corner stays hidden once closed (remembered in this browser).
const HINT_CLOSED = "wallmap.hintClosed";
if (remember.get(HINT_CLOSED, "0") === "1") $("hint").hidden = true;
$("hintclose").addEventListener("click", () => {
  remember.set(HINT_CLOSED, "1");
  $("hint").hidden = true;
});
$("theme").addEventListener("click", () => {
  const next = prefs.personal.theme === "auto" ? "light" : prefs.personal.theme === "light" ? "dark" : "auto";
  prefs.personal.theme = next;
  applyTheme();
  void savePersonal("theme", next);
});
mountCoffee($("coffeebox"));

// ---- search: find an Image by Caption or Description, ease the camera to it and ring it briefly

const findEl = $<HTMLInputElement>("find");
const findList = $("findlist");
let found: { id: number; caption: string; description?: string }[] = [];
let foundLinks: { id: number; from: number; to: number; label: string }[] = [];
/** One row of the search list: Images first, then Links. */
const hits = (): ({ kind: "image"; id: number } | { kind: "link"; id: number })[] => [...found.map((f) => ({ kind: "image" as const, id: f.id })), ...foundLinks.map((l) => ({ kind: "link" as const, id: l.id }))];
let activeHit = 0;
let findTimer = 0;
let findTicket = 0;

function focusSearch(): void {
  if (!scene) return;
  findEl.focus();
  findEl.select();
}
function closeFind(): void {
  findList.classList.remove("open");
}
function paintFind(): void {
  findList.replaceChildren();
  if (!findEl.value.trim()) return closeFind();
  if (found.length === 0 && foundLinks.length === 0) {
    const li = document.createElement("li");
    li.className = "none";
    li.textContent = "Nothing has that ID, Caption, Description or Link label.";
    findList.append(li);
  }
  found.forEach((f, n) => {
    const li = document.createElement("li");
    li.className = n === activeHit ? "active" : "";
    const b = document.createElement("b");
    b.textContent = f.caption || `Image #${f.id}`;
    const sp = document.createElement("span");
    const q = findEl.value.trim().toLowerCase();
    const inDescription = !!f.description && !f.caption.toLowerCase().includes(q) && !/^#?\s*\d+$/.test(q);
    sp.textContent = `#${f.id} · ${inDescription ? "in Description" : byId.get(f.id)?.pictureId != null ? "picture" : "placeholder"}`;
    li.append(b, sp);
    li.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      chooseHit(f.id);
    });
    findList.append(li);
  });
  const nameOf = (id: number) => byId.get(id)?.caption || `#${id}`;
  foundLinks.forEach((l, n) => {
    const li = document.createElement("li");
    li.className = found.length + n === activeHit ? "active" : "";
    const b = document.createElement("b");
    b.textContent = l.label || `${nameOf(l.from)} → ${nameOf(l.to)}`;
    const sp = document.createElement("span");
    sp.textContent = `L${l.id} · Link`;
    li.append(b, sp);
    li.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      chooseLink(l.id);
    });
    findList.append(li);
  });
  findList.classList.add("open");
}
/** Selects a Link and eases the camera to the two Images it joins. */
function chooseLink(id: number): void {
  closeFind();
  findEl.blur();
  const l = scene?.links.find((x) => x.id === id);
  if (!scene || !l) return;
  const ends = [shownAs(scene, byId, l.from), shownAs(scene, byId, l.to)].filter((i): i is SceneImage => !!i);
  const b = boundsOf(ends);
  selection = new Set();
  selectedLink = id;
  adding = false;
  if (b) animateTo(fit(b, Math.max(200, width - (width > 800 ? 340 : 0)), height, 140, 1.4));
  renderTools();
  requestDraw();
}
function chooseHit(id: number): void {
  closeFind();
  findEl.blur();
  focusImage(id, true);
}
/** Selects an Image, eases the camera to it, and rings it. */
function focusImage(id: number, ring: boolean): void {
  if (!scene) return;
  const target = shownAs(scene, byId, id);
  if (!target) return;
  selection = new Set([target.id]);
  selectedLink = null;
  adding = false;
  const room = width > 800 ? 340 : 0; // the panel opens on the right when something is selected
  const cam = fit({ minX: target.x, minY: target.y, maxX: target.x + target.w, maxY: target.y + target.h + (target.pictureId !== null ? CAPTION_STRIP : 0) }, Math.max(200, width - room), height, 140, 1.4);
  animateTo(cam);
  if (ring) pulse = { id: target.id, start: performance.now() };
  renderTools();
  requestDraw();
}
findEl.addEventListener("input", () => {
  clearTimeout(findTimer);
  findTimer = window.setTimeout(async () => {
    const q = findEl.value.trim();
    const ticket = ++findTicket;
    if (!q) {
      found = [];
      foundLinks = [];
      return paintFind();
    }
    try {
      const r = await get<{ images: { id: number; caption: string; description?: string }[]; links?: { id: number; from: number; to: number; label: string }[] }>(`/api/search?q=${encodeURIComponent(q)}`);
      if (ticket !== findTicket) return;
      found = r.images;
      foundLinks = r.links ?? [];
      activeHit = 0;
      paintFind();
    } catch {
      closeFind();
    }
  }, 80);
});
findEl.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const n = hits().length;
    if (n) activeHit = (activeHit + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
    paintFind();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const hit = hits()[activeHit];
    if (hit) (hit.kind === "image" ? chooseHit : chooseLink)(hit.id);
  } else if (e.key === "Escape") {
    findEl.value = "";
    found = [];
    foundLinks = [];
    closeFind();
    findEl.blur();
    canvas.focus();
  }
});
findEl.addEventListener("blur", () => window.setTimeout(closeFind, 120));

// ---- live updates and start

/** The Wall the server had open when the home page was last shown ("" for none). */
let homeCurrent = "";

function listen(): void {
  const live = $("live");
  const source = new EventSource("/api/events");
  source.addEventListener("hello", () => {
    live.classList.add("on");
    $("livetext").textContent = "live";
    live.title = "Live: changes from the CLI or an AI show up here at once";
  });
  source.addEventListener("change", () => {
    if (document.body.classList.contains("home")) {
      // Another program (the desktop app's menu, the CLI) opened or made a Wall while the home page was showing: follow it.
      void get<{ current: string }>("/api/home").then((h) => {
        if (h.current !== homeCurrent && document.body.classList.contains("home")) {
          history.replaceState(null, "", location.pathname);
          void loadScene(true);
        }
      }, () => undefined);
      return;
    }
    if (drag) return;
    void loadScene();
  });
  source.addEventListener("settings", () => void loadSettings());
  // a phone paired, was removed, or a code was made or used: the Phone tab follows
  source.addEventListener("devices", () => {
    if (settingsEl.classList.contains("open") && currentTab() === "phone") settingsSheet?.refresh();
  });
  source.onerror = () => {
    live.classList.remove("on");
    $("livetext").textContent = "offline";
    live.title = "Offline: not connected to Wallmap";
  };
}

/** `#settings=phone` (the desktop app's "Pair a Phone…" menu item) opens Settings on that tab. True when it did. */
function openSettingsFromHash(): boolean {
  const tabName = location.hash.match(/^#settings=(\w+)$/)?.[1];
  if (!tabName) return false;
  history.replaceState(null, "", location.pathname);
  if (tabName === "phone" || tabName === "you" || tabName === "wall") chooseTab(tabName);
  if (settingsEl.classList.contains("open")) settingsSheet?.refresh();
  else openSettings();
  return true;
}
window.addEventListener("hashchange", () => void openSettingsFromHash());

/** The service worker keeps only the app shell; it needs a secure context, so it stays off at http://<LAN address>. */
function registerServiceWorker(): void {
  if (isSecureContext && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}

async function start(): Promise<void> {
  // the page itself must not zoom (iOS Safari ignores user-scalable=no)
  document.addEventListener("gesturestart", (e) => e.preventDefault());
  // a phone opening /pair, or one whose cookie is gone, sees only the pair view
  if (location.pathname === "/pair") {
    showPair($("pairview"));
    registerServiceWorker();
    return;
  }
  registerServiceWorker();
  // the remembered theme avoids a flash before the settings arrive
  const early = remember.get("wallmap-theme", "auto");
  if (early === "light" || early === "dark" || early === "auto") prefs.personal.theme = early;
  applyTheme();
  resize();
  listen();
  await loadSettings();
  if (location.hash === "#home") await showHome();
  else await loadScene(true);
  const wanted = remember.get("wallmap-sheet", "none");
  // #settings=phone (the desktop app's "Pair a Phone…" menu item) opens Settings on the Phone tab
  if (openSettingsFromHash()) {
    // opened by the address
  } else if (wanted === "settings") openSettings();
  else if (wanted === "history" && scene) openHistory();
}
void start();
