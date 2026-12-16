// On a phone the Image panel is a bottom sheet: it peeks at about 40% or fills the screen, has a grab bar on top,
// and a drag down closes it (as the ‹ › tab does on a computer). Vertical drags and taps on the grab bar and the
// panel's head are handled here; the panel's own content keeps scrolling normally.
import { remember } from "./prefs.js";

const GRAB = 56; // px from the sheet's top edge that start a drag (the grab bar and the top of the head)

export interface SheetHooks {
  /** True when the sheet layout is in use (a narrow window). */
  isSheet: () => boolean;
  /** Hide the panel (the same choice as the side tab; remembered). */
  collapse: () => void;
}

export function mountSheet(panel: HTMLElement, hooks: SheetHooks): { sync: () => void } {
  const full = remember.get("wallmap-panel-size", "peek") === "full";
  panel.classList.toggle("full", full);
  const sync = () => panel.classList.toggle("full", remember.get("wallmap-panel-size", "peek") === "full");
  const setSize = (size: "peek" | "full") => {
    remember.set("wallmap-panel-size", size);
    sync();
  };
  let drag: { id: number; y0: number; t0: number; dy: number; moved: boolean } | null = null;

  panel.addEventListener("pointerdown", (e) => {
    if (!hooks.isSheet() || (e.pointerType === "mouse" && e.button !== 0)) return;
    const top = panel.getBoundingClientRect().top;
    if (e.clientY - top > GRAB) return;
    if (e.target instanceof Element && e.target.closest("button, a, input, select, textarea")) return;
    drag = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, dy: 0, moved: false };
    panel.setPointerCapture(e.pointerId);
  });
  panel.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    drag.dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(drag.dy) < 6) return;
    drag.moved = true;
    panel.classList.add("dragging");
    // follow the finger downwards; upwards only a little (it grows to full when released)
    const dy = drag.dy < 0 ? drag.dy / 4 : drag.dy;
    panel.style.transform = `translateY(${Math.max(dy, -40)}px)`;
  });
  const end = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    panel.classList.remove("dragging");
    panel.style.transform = "";
    if (panel.hasPointerCapture(e.pointerId)) panel.releasePointerCapture(e.pointerId);
    const isFull = panel.classList.contains("full");
    if (!d.moved) {
      if (e.type === "pointerup") setSize(isFull ? "peek" : "full"); // a tap on the grab bar
      return;
    }
    if (e.type === "pointercancel") return;
    const fast = Math.abs(d.dy) / Math.max(1, e.timeStamp - d.t0) > 0.6; // px per ms
    if (d.dy > (fast ? 24 : 90)) {
      if (isFull) setSize("peek");
      else hooks.collapse();
    } else if (d.dy < -(fast ? 24 : 60)) setSize("full");
  };
  panel.addEventListener("pointerup", end);
  panel.addEventListener("pointercancel", end);
  return { sync };
}
