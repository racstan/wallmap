// The Board view: state, pointer and keyboard handling, and talking to the server. Drawing is draw.ts.
import { get, post, upload } from "./api.js";
import { fit, lerp, pan, toWorld, zoomAt, type Camera } from "./camera.js";
import { draw, type View } from "./draw.js";
import { CAPTION_STRIP, boundsOf, centre, distanceToSegment, edgePoint, hiddenImages, hitCorner, hitImage, hitSide, overlaps, resizeBox, shownAs, type Box, type Corner, type SceneData, type SceneImage } from "./geometry.js";
import { renderHome } from "./home.js";
import { paletteFor } from "./theme.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const ctx = canvas.getContext("2d")!;
const stage = $("stage");
const tools = $("tools");
const editor = $<HTMLInputElement>("editor");
const quick = $<HTMLInputElement>("quick");
const toastEl = $("toast");
const homeEl = $("home");
const dark = matchMedia("(prefers-color-scheme: dark)");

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
function pictureFor(id: number): CanvasImageSource | undefined {
  const key = `${scene?.key}:${id}`;
  const have = pictures.get(key);
  if (have && have !== "loading" && have !== "failed") return have;
  if (!have) {
    pictures.set(key, "loading");
    const sample = scene?.images.find((i) => i.pictureId === id);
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
  const view: View = { scene, byId, camera, selection, selectedLink, hover, linkDrag, marquee, palette: paletteFor(dark.matches), picture: pictureFor, width, height, dpr };
  draw(ctx, view);
}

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
dark.addEventListener("change", requestDraw);

// ---- camera

let animation = 0;
function animateTo(target: Camera, ms = 320): void {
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

// ---- loading the Board

async function loadScene(first = false): Promise<void> {
  const ticket = ++loadingScene;
  let next: SceneData;
  try {
    next = await get<SceneData>("/api/board");
  } catch (e) {
    if ((e as { status?: number }).status === 409) {
      await showHome();
      return;
    }
    toast((e as Error).message, true);
    return;
  }
  if (ticket !== loadingScene) return;
  const changedBoard = !scene || scene.key !== next.key;
  if (changedBoard) {
    pictures.clear();
    selection = new Set();
    selectedLink = null;
  }
  scene = next;
  scene.images.sort((a, b) => a.z - b.z || a.id - b.id);
  byId = new Map(scene.images.map((i) => [i.id, i]));
  if (pendingSelect) {
    selection = new Set(pendingSelect.filter((id) => byId.has(id)));
    selectedLink = null;
    pendingSelect = null;
  } else selection = new Set([...selection].filter((id) => byId.has(id)));
  if (selectedLink !== null && !scene.links.some((l) => l.id === selectedLink)) selectedLink = null;
  if (changedBoard || first) camera = fitCamera();
  $("title").textContent = scene.name;
  document.title = `${scene.name} - Wallmap`;
  $("counts").textContent = `${scene.images.length} Images, ${scene.links.length} Links, ${scene.stacks.length} Stacks`;
  homeEl.style.display = "none";
  renderTools();
  requestDraw();
}

async function showHome(): Promise<void> {
  scene = null;
  homeEl.style.display = "block";
  $("title").textContent = "Wallmap";
  $("counts").textContent = "";
  tools.hidden = true;
  await renderHome(homeEl, () => {
    history.replaceState(null, "", location.pathname);
    void loadScene(true);
  });
}

// ---- writes

interface Op {
  op: string;
  [key: string]: unknown;
}

async function send(ops: Op[], summary?: string, select?: "result" | number[]): Promise<void> {
  try {
    const r = await post<{ ids: number[] }>("/api/ops", { ops, summary });
    if (select === "result") pendingSelect = r.ids;
    else if (select) pendingSelect = select;
  } catch (e) {
    toast((e as Error).message, true);
  }
  await loadScene();
}

async function doHistory(kind: "undo" | "redo"): Promise<void> {
  try {
    const r = await post<{ summary: string }>(`/api/${kind}`);
    toast(`${kind === "undo" ? "Undid" : "Redid"}: ${r.summary}`);
  } catch (e) {
    toast((e as Error).message, true);
  }
  await loadScene();
}

let toastTimer = 0;
function toast(text: string, error = false): void {
  toastEl.textContent = text;
  toastEl.className = error ? "error" : "";
  toastEl.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.style.display = "none"), error ? 5000 : 2500);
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
  const [x, y] = freePlace(cx, cy, 200, 120);
  await send([{ op: "add_image", caption: text, x, y }], undefined, "result");
}

async function addFiles(files: File[], at?: [number, number]): Promise<void> {
  let [cx, cy] = at ?? viewCentre();
  const made: number[] = [];
  for (const f of files) {
    if (!f.type.startsWith("image/")) continue;
    try {
      const [x, y] = freePlace(cx, cy, 240, 180);
      const caption = f.name.replace(/\.[^.]+$/, "");
      const r = await upload<{ id: number }>(`/api/upload?x=${x}&y=${y}&caption=${encodeURIComponent(caption)}`, f);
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
  | { kind: "press"; id: number; sx: number; sy: number; shift: boolean; wasSelected: boolean }
  | { kind: "move"; ids: number[]; orig: Map<number, [number, number]>; wx: number; wy: number; moved: boolean }
  | { kind: "resize"; id: number; corner: Corner; orig: Box; free: boolean }
  | { kind: "link"; from: number }
  | { kind: "marquee"; wx: number; wy: number };

let drag: Drag | null = null;
const pointers = new Map<number, { x: number; y: number }>();
let pinch: { dist: number; mx: number; my: number } | null = null;

canvas.addEventListener("pointerdown", (e) => {
  closeEditor(true);
  canvas.focus();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!scene) return;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    drag = null;
    marquee = null;
    return;
  }
  const [wx, wy] = worldOf(e);
  lastPointerWorld = [wx, wy];
  if (e.button === 1 || (e.button === 0 && spaceHeld)) {
    drag = { kind: "pan", moved: true, sx: e.clientX, sy: e.clientY };
    canvas.style.cursor = "grabbing";
    return;
  }
  if (e.button !== 0) return;
  const reach = 9 / camera.scale;
  const single = selection.size === 1 ? byId.get([...selection][0]!) : undefined;
  if (single) {
    const corner = hitCorner(single, wx, wy, reach);
    if (corner) {
      drag = { kind: "resize", id: single.id, corner, orig: { x: single.x, y: single.y, w: single.w, h: single.h }, free: e.shiftKey };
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
    drag = { kind: "press", id: hit.id, sx: e.clientX, sy: e.clientY, shift: e.shiftKey || e.ctrlKey || e.metaKey, wasSelected: selection.has(hit.id) };
    if (!selection.has(hit.id) && !(e.shiftKey || e.ctrlKey || e.metaKey)) selection = new Set([hit.id]);
    else if (!selection.has(hit.id)) selection.add(hit.id);
    renderTools();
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
    const reach = 9 / camera.scale;
    const cand = (selection.size === 1 ? byId.get([...selection][0]!) : undefined) ?? h;
    const onHandle = cand && (hitSide(cand, wx, wy, reach) || (selection.has(cand.id) && selection.size === 1 && hitCorner(cand, wx, wy, reach)));
    canvas.style.cursor = spaceHeld ? "grab" : onHandle ? "crosshair" : id !== null || hitLinkAt(wx, wy) !== null ? "pointer" : "default";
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
      drag = { kind: "move", ids, orig: new Map(ids.map((id) => [id, [byId.get(id)!.x, byId.get(id)!.y]])), wx: sx, wy: sy, moved: false };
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
  const parts: string[] = [btn("undo", "Undo", scene.canUndo, "Ctrl+Z"), btn("redo", "Redo", scene.canRedo, "Ctrl+Shift+Z"), btn("fit", "Fit to screen", true, "F")];
  if (sel.length > 0) {
    parts.push('<span class="sep"></span>', btn("front", "To front", true, "]"), btn("back", "To back", true, "["));
    if (sel.length >= 2 && stacks.size === 0) parts.push(btn("stack", "Make Stack", true, "Ctrl+G"));
    if (stack) parts.push(btn(stack.fanned ? "gather" : "fan", stack.fanned ? "Gather" : "Fan out"), btn("unstack", "Take out of Stack"));
    if (sel.some((i) => i.pictureId === null)) parts.push('<label class="btn" title="Tile colour">Colour <input type="color" id="tint" value="#c9b58a" /></label>');
    parts.push(btn("delete", "Delete", true, "Delete"));
  } else if (selectedLink !== null) {
    parts.push('<span class="sep"></span>', btn("label", "Label"), btn("deletelink", "Delete Link", true, "Delete"));
  }
  tools.innerHTML = parts.join("");
  tools.hidden = false;
  const tint = document.getElementById("tint") as HTMLInputElement | null;
  tint?.addEventListener("change", () => void send(sel.filter((i) => i.pictureId === null).map((i) => ({ op: "color", image: i.id, color: tint.value }))));
}

tools.addEventListener("click", (e) => {
  const act = (e.target as HTMLElement).closest("button")?.dataset.act;
  if (act) void runAction(act);
});

async function runAction(act: string): Promise<void> {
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
  const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
  if (inField) return;
  if (!scene) return;
  const mod = e.ctrlKey || e.metaKey;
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
    renderTools();
    requestDraw();
  } else if (e.key === "Enter" && selection.size === 1) {
    editCaption(byId.get([...selection][0]!)!);
  } else if (e.key === "Enter" && selectedLink !== null) {
    editLinkLabel(selectedLink);
  } else if (!mod && e.key.toLowerCase() === "f") void runAction("fit");
  else if (e.key === "]") void runAction("front");
  else if (e.key === "[") void runAction("back");
  else if (!mod && !e.altKey && e.key.length === 1) quick.focus(); // typing starts a Placeholder Image
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") {
    spaceHeld = false;
    canvas.style.cursor = "default";
  }
});

// ---- adding: typing, picking, pasting, dropping

const submitQuick = () => {
  const text = quick.value;
  quick.value = "";
  if (isUrl(text)) void addUrl(text);
  else void addPlaceholder(text);
};
quick.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter") submitQuick();
  else if (e.key === "Escape") {
    quick.value = "";
    quick.blur();
    canvas.focus();
  }
});
$("quickAdd").addEventListener("click", submitQuick);
$<HTMLInputElement>("pick").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  void addFiles([...(input.files ?? [])]);
  input.value = "";
});

document.addEventListener("paste", (e) => {
  if (!scene || e.target instanceof HTMLInputElement) return;
  const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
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

// ---- live updates and start

$("homeBtn").addEventListener("click", () => void showHome());

function listen(): void {
  const live = $("live");
  const source = new EventSource("/api/events");
  source.addEventListener("hello", () => live.classList.add("on"));
  source.addEventListener("change", () => {
    if (homeEl.style.display === "block") return;
    if (drag) return;
    void loadScene();
  });
  source.onerror = () => live.classList.remove("on");
}

async function start(): Promise<void> {
  resize();
  listen();
  if (location.hash === "#home") await showHome();
  else await loadScene(true);
}
void start();
