// Moving Images: animated GIF and WebP, and videos (MP4, WebM). A still picture is decoded once into a
// small bitmap (main.ts); a moving one is a "clip" that gives the canvas its current frame each time it is
// drawn. Animated pictures are decoded frame by frame with WebCodecs' ImageDecoder (so the page controls
// looping, play-once and pause), or, where ImageDecoder is missing, shown through a live <img> that loops.
// A video is drawn from a hidden, always muted <video>. Playback state is per picture, for this page session.
// (docs/architecture/ui.md)

export type MovingMode = "loop" | "once" | "paused";

/** The longest side of a decoded frame, and the memory all the frames of one animation may use. */
const FRAME_SIDE = 640;
const MIN_FRAME_SIDE = 160;
const FRAME_BUDGET = 96 * 1024 * 1024;
const DEFAULT_MS = 100;

interface Decoded {
  image: { close(): void; duration?: number | null };
}
interface DecoderLike {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(options: { frameIndex: number }): Promise<Decoded>;
  close(): void;
}
type DecoderClass = new (init: { data: ArrayBuffer; type: string }) => DecoderLike;
const Decoder = (globalThis as unknown as { ImageDecoder?: DecoderClass }).ImageDecoder;

export interface Clip {
  /** The frame to draw now, or undefined while nothing is ready. Call it once per drawn frame. */
  frame(now: number): CanvasImageSource | undefined;
  /** Whether it is playing (so the page keeps redrawing while it is on screen). */
  playing(): boolean;
  /** Called when the clip is not drawn this round (off screen): a video then stops decoding. */
  idle(): void;
  /** Applies the setting or an override to the clip. */
  sync(): void;
  /** True when it could not be decoded (the page then shows the first frame as a still). */
  failed(): boolean;
  dispose(): void;
}

interface Control {
  mode: () => MovingMode;
  /** Set by the panel's Play button: wins over the setting for this picture until the page reloads. */
  override: "play" | "pause" | null;
  redraw: () => void;
}

/** Whether the clip should play, and whether it loops, from the setting and the override. */
export function effective(mode: MovingMode, override: "play" | "pause" | null): { play: boolean; loop: boolean } {
  if (override === "pause") return { play: false, loop: mode !== "once" };
  if (override === "play") return { play: true, loop: mode !== "once" };
  return { play: mode !== "paused", loop: mode === "loop" };
}

const hidden = (() => {
  let box: HTMLDivElement | null = null;
  return () => {
    if (!box) {
      box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1";
      document.body.append(box);
    }
    return box;
  };
})();

// ---- video

function videoClip(url: string, c: Control, size: { w: number; h: number }): Clip {
  const v = document.createElement("video");
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.setAttribute("muted", "");
  v.src = url;
  hidden().append(v);
  let failed = false;
  let ready = false;
  let suspended = false;
  const refresh = () => c.redraw();
  v.addEventListener("loadeddata", () => {
    ready = true;
    v.width = v.videoWidth || size.w;
    v.height = v.videoHeight || size.h;
    sync();
    refresh();
  });
  v.addEventListener("seeked", refresh);
  v.addEventListener("ended", refresh);
  v.addEventListener("error", () => {
    failed = true;
    refresh();
  });
  const sync = () => {
    if (!ready) return;
    suspended = false;
    const e = effective(c.mode(), c.override);
    v.loop = e.loop;
    if (e.play) {
      if (v.ended) {
        // a video that finished a "play once" stays on its last frame until the setting or the button changes
        if (!e.loop && c.override !== "play") return;
        v.currentTime = 0;
      }
      void v.play().catch(() => undefined);
    } else {
      v.pause();
      if (c.override === null && v.currentTime > 0) v.currentTime = 0; // "paused" shows the first frame
    }
  };
  return {
    frame: () => {
      if (suspended) sync();
      return ready && v.readyState >= 2 ? v : undefined;
    },
    playing: () => ready && !v.paused && !v.ended,
    idle: () => {
      if (ready && !v.paused) {
        v.pause();
        suspended = true;
      }
    },
    sync,
    failed: () => failed,
    dispose: () => {
      v.pause();
      v.removeAttribute("src");
      v.load();
      v.remove();
    },
  };
}

// ---- animated GIF and WebP through ImageDecoder

function decodedClip(url: string, c: Control, size: { w: number; h: number }): Clip {
  let decoder: DecoderLike | null = null;
  let count = 0;
  let failed = false;
  let target = { w: 1, h: 1 };
  const frames = new Map<number, { bitmap: ImageBitmap; ms: number }>();
  const asked = new Set<number>();
  let index = 0;
  let since = 0;
  let ended = false;
  let wasPlaying = false;
  let shown: ImageBitmap | undefined;

  const frameBytes = () => target.w * target.h * 4;
  const want = (n: number) => {
    if (!decoder || n < 0 || n >= count || frames.has(n) || asked.has(n)) return;
    asked.add(n);
    decoder
      .decode({ frameIndex: n })
      .then(async ({ image }) => {
        const ms = image.duration ? image.duration / 1000 : DEFAULT_MS;
        const bitmap = await createImageBitmap(image as unknown as ImageBitmapSource, { resizeWidth: target.w, resizeHeight: target.h, resizeQuality: "medium" });
        image.close();
        frames.set(n, { bitmap, ms: ms >= 20 ? ms : DEFAULT_MS });
        asked.delete(n);
        // keep memory bounded when there are too many frames to hold: drop the ones far from the current frame
        if (frames.size * frameBytes() > FRAME_BUDGET * 1.25) {
          for (const [k, f] of frames) if (k !== index && (k < index - 1 || k > index + 6) && f.bitmap !== shown) {
            f.bitmap.close();
            frames.delete(k);
          }
        }
        c.redraw();
      })
      .catch(() => {
        asked.delete(n);
        if (frames.size === 0) failed = true;
        c.redraw();
      });
  };

  void (async () => {
    try {
      if (!Decoder) throw new Error("no ImageDecoder");
      const res = await fetch(url);
      const type = (res.headers.get("content-type") ?? "image/gif").split(";")[0]!.trim();
      const d = new Decoder({ data: await res.arrayBuffer(), type });
      await d.tracks.ready;
      count = d.tracks.selectedTrack?.frameCount ?? 0;
      if (count < 1) throw new Error("no frames");
      decoder = d;
      // size the frames so that all of them fit in the budget when possible
      const k0 = Math.min(1, FRAME_SIDE / Math.max(size.w, size.h));
      const bytes = count * size.w * k0 * size.h * k0 * 4;
      const k = Math.max(Math.min(1, MIN_FRAME_SIDE / Math.max(size.w, size.h)), bytes > FRAME_BUDGET ? k0 * Math.sqrt(FRAME_BUDGET / bytes) : k0);
      target = { w: Math.max(1, Math.round(size.w * k)), h: Math.max(1, Math.round(size.h * k)) };
      want(0);
      want(1);
    } catch {
      failed = true;
      c.redraw();
    }
  })();

  const restart = () => {
    index = 0;
    ended = false;
    since = performance.now();
  };
  const sync = () => {
    const e = effective(c.mode(), c.override);
    if (!e.play) {
      if (c.override === null) restart(); // "paused" shows the first frame
    } else if (ended && (e.loop || c.override === "play")) restart();
    else if (!wasPlaying) since = performance.now();
    wasPlaying = e.play;
    c.redraw();
  };

  return {
    frame: (now) => {
      const e = effective(c.mode(), c.override);
      let f = frames.get(index);
      if (f && since === 0) since = now;
      if (f && e.play && !ended) {
        const age = now - since;
        if (age >= f.ms) {
          const next = index + 1 < count ? index + 1 : e.loop ? 0 : -1;
          if (next === -1) ended = true;
          else if (frames.has(next)) {
            index = next;
            since = age < f.ms * 2 ? since + f.ms : now;
            f = frames.get(index)!;
          }
          // else: the next frame is still being decoded; stay on this one
        }
      }
      for (let k = 1; k <= 3; k++) want((index + k) % Math.max(1, count));
      want(index);
      const now2 = frames.get(index);
      if (now2) shown = now2.bitmap;
      return shown;
    },
    playing: () => !!decoder && effective(c.mode(), c.override).play && !ended && count > 1,
    idle: () => undefined,
    sync,
    failed: () => failed,
    dispose: () => {
      decoder?.close();
      for (const f of frames.values()) f.bitmap.close();
      frames.clear();
      decoder = null;
    },
  };
}

// ---- animated picture through a live <img> (no ImageDecoder): it loops; "paused" shows a snapshot of the first frame

function imgClip(url: string, c: Control, size: { w: number; h: number }): Clip {
  const img = document.createElement("img");
  img.alt = "";
  let ready = false;
  let failed = false;
  let still: HTMLCanvasElement | null = null;
  img.addEventListener("load", () => {
    ready = true;
    const k = Math.min(1, FRAME_SIDE / Math.max(size.w, size.h));
    const snap = document.createElement("canvas");
    snap.width = Math.max(1, Math.round(size.w * k));
    snap.height = Math.max(1, Math.round(size.h * k));
    snap.getContext("2d")?.drawImage(img, 0, 0, snap.width, snap.height);
    still = snap;
    c.redraw();
  });
  img.addEventListener("error", () => {
    failed = true;
    c.redraw();
  });
  img.src = url;
  hidden().append(img);
  const playing = () => ready && effective(c.mode(), c.override).play;
  return {
    frame: () => (!ready ? undefined : playing() ? img : (still ?? img)),
    playing,
    idle: () => undefined,
    sync: () => c.redraw(),
    failed: () => failed,
    dispose: () => img.remove(),
  };
}

// ---- the set of clips

export interface Clips {
  /** The clip for a picture (made on first use). */
  get(key: string, pictureId: number, kind: "animated" | "video", size: { w: number; h: number }): Clip;
  /** Pictures whose Play/Pause the user changed by hand; the setting no longer decides for these. */
  toggle(key: string, pictureId: number): void;
  isPlaying(key: string): boolean;
  /** Applies a changed setting to every clip. */
  syncAll(): void;
  /** After a draw: stops the clips that were not drawn (off screen); true when a drawn one is playing, so the page must draw again. */
  settle(drawn: Set<string>): boolean;
  clear(): void;
}

export function createClips(mode: () => MovingMode, redraw: () => void): Clips {
  const clips = new Map<string, { clip: Clip; control: Control }>();
  return {
    get(key, pictureId, kind, size) {
      let have = clips.get(key);
      if (!have) {
        const control: Control = { mode, override: null, redraw };
        const url = `/api/picture/${pictureId}`;
        const clip = kind === "video" ? videoClip(url, control, size) : Decoder ? decodedClip(url, control, size) : imgClip(url, control, size);
        have = { clip, control };
        clips.set(key, have);
      }
      return have.clip;
    },
    toggle(key) {
      const have = clips.get(key);
      if (!have) return;
      have.control.override = have.clip.playing() ? "pause" : "play";
      have.clip.sync();
    },
    isPlaying: (key) => clips.get(key)?.clip.playing() ?? false,
    settle(drawn) {
      let live = false;
      for (const [key, { clip }] of clips) {
        if (drawn.has(key)) live = clip.playing() || live;
        else clip.idle();
      }
      return live;
    },
    syncAll() {
      for (const { clip } of clips.values()) clip.sync();
    },
    clear() {
      for (const { clip } of clips.values()) clip.dispose();
      clips.clear();
    },
  };
}
