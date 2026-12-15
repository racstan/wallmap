// The History sheet: Undo and Redo, the recent Changes and who made them (you in the page, at the command
// line, an AI assistant), and Stop Wallmap. Each section is collapsible and remembers whether it was open.
import { get, post } from "./api.js";
import { remember } from "./prefs.js";

interface Chg {
  id: number;
  at: string;
  actor: string;
  summary: string;
  undoneAt: string | null;
  undoneBy: string | null;
}

export interface ManageContext {
  close: () => void;
  stop: () => void;
  /** Runs undo or redo (the page reloads the Board); returns what it did, or an error. */
  history: (kind: "undo" | "redo") => Promise<string>;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

const WHO: Record<string, string> = { dashboard: "You, in the page", cli: "You, at the command line", mcp: "An AI assistant" };
const who = (actor: string) => WHO[actor] ?? actor;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function section(id: string, title: string, fallback: boolean): { root: HTMLDetailsElement; body: HTMLElement } {
  const root = el("details", "", "msection");
  const key = `wallmap-manage-${id}`;
  root.open = remember.get(key, fallback ? "open" : "closed") === "open";
  const summary = el("summary");
  summary.append(el("h3", title));
  const body = el("div", "", "mbody");
  root.append(summary, body);
  root.addEventListener("toggle", () => remember.set(key, root.open ? "open" : "closed"));
  return { root, body };
}

export function openManage(root: HTMLElement, ctx: ManageContext): { refresh: () => void; close: () => void } {
  root.classList.add("open");
  const head = el("div", "", "mhead");
  const closeBtn = el("button", "Close", "btn small");
  closeBtn.addEventListener("click", ctx.close);
  head.append(el("h2", "History"), closeBtn);
  const note = el("p", "", "mnote");
  note.setAttribute("role", "status");
  const say = (t: string, error = false) => {
    note.textContent = t;
    note.classList.toggle("error", error);
  };

  const hist = section("history", "Recent Changes", true);
  const stopS = section("stop", "Stop Wallmap", false);

  const undo = el("button", "Undo", "btn small");
  const redo = el("button", "Redo", "btn small");
  const bar = el("div", "", "mline");
  bar.append(undo, redo);
  const list = el("div");
  hist.body.append(el("p", "Every Change can be undone, whoever made it.", "mnote"), bar, list);
  const stopBtn = el("button", "Stop Wallmap", "btn");
  stopS.body.append(el("p", "Stops Wallmap on this computer. Your Boards stay as they are. Start it again with wallmap open.", "mnote"), stopBtn);
  stopBtn.addEventListener("click", ctx.stop);

  const run = (kind: "undo" | "redo") => async () => {
    say(await ctx.history(kind));
    await paint();
  };
  undo.addEventListener("click", () => void run("undo")());
  redo.addEventListener("click", () => void run("redo")());

  async function paint(): Promise<void> {
    undo.disabled = !ctx.canUndo();
    redo.disabled = !ctx.canRedo();
    try {
      const c = (await get<{ changes: Chg[] }>("/api/history?limit=40")).changes;
      list.replaceChildren();
      if (c.length === 0) list.append(el("p", "Nothing has changed yet.", "mnote"));
      for (const x of c) {
        const row = el("div", "", "mrow");
        const text = el("div", "", "mtext");
        text.append(el("span", x.summary + (x.undoneAt ? " (undone)" : "")), el("span", `${when(x.at)} · ${who(x.actor)}${x.undoneBy ? `, undone by ${who(x.undoneBy)}` : ""}`, "mmeta"));
        row.append(text);
        list.append(row);
      }
    } catch {
      say("Could not read the History.", true);
    }
  }
  root.replaceChildren(head, note, hist.root, stopS.root);
  void paint();
  return { refresh: () => void paint(), close: () => root.classList.remove("open") };
}

export async function stopWallmap(): Promise<boolean> {
  try {
    await post("/api/stop");
    return true;
  } catch {
    return false;
  }
}
