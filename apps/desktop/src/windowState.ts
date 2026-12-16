// Window size, position and maximized state, kept in a small JSON file in the app's data folder.
import { screen } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

const DEFAULT: WindowState = { width: 1280, height: 820, maximized: false };

export function loadWindowState(file: string): WindowState {
  try {
    const s = { ...DEFAULT, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<WindowState>) };
    const width = Math.max(640, Math.round(Number(s.width)) || DEFAULT.width);
    const height = Math.max(420, Math.round(Number(s.height)) || DEFAULT.height);
    const state: WindowState = { width, height, maximized: s.maximized === true };
    if (Number.isFinite(s.x) && Number.isFinite(s.y)) {
      // Keep the window only if it is mostly on a display that still exists.
      const rect = { x: Math.round(s.x!), y: Math.round(s.y!), width, height };
      const area = screen.getDisplayMatching(rect).workArea;
      const overlapW = Math.min(rect.x + width, area.x + area.width) - Math.max(rect.x, area.x);
      const overlapH = Math.min(rect.y + height, area.y + area.height) - Math.max(rect.y, area.y);
      if (overlapW >= 200 && overlapH >= 120) {
        state.x = rect.x;
        state.y = rect.y;
      }
    }
    state.width = Math.min(state.width, screen.getDisplayMatching({ x: state.x ?? 0, y: state.y ?? 0, width, height }).workArea.width);
    state.height = Math.min(state.height, screen.getDisplayMatching({ x: state.x ?? 0, y: state.y ?? 0, width, height }).workArea.height);
    return state;
  } catch {
    return { ...DEFAULT };
  }
}

export function saveWindowState(file: string, state: WindowState): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // Not being able to remember the window is not worth a message.
  }
}
