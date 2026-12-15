// The Settings sheet: two tabs, "You" (personal, kept in your Wallmap folder) and "This Board" (kept in
// the Board file, each change undoable). Built from the same table the CLI uses (src/settings/spec.ts, sent
// by /api/settings), so each setting has a label, a one-line hint and a control. A change is saved at once
// and the view behind the sheet follows.
import { remember } from "./prefs.js";

export type Value = string | boolean;

export interface Spec {
  label: string;
  hint: string;
  group: string;
  default: Value;
  field: { type: "enum"; choices: { value: string; label: string }[] } | { type: "bool" | "text" | "palette"; multiline?: boolean };
}

export interface SettingsPayload {
  personal: Record<string, Value>;
  personalSpec: Record<string, Spec>;
  board: Record<string, Value> | null;
  boardSpec: Record<string, Spec>;
}

export interface SheetHooks {
  get: () => SettingsPayload | null;
  /** Saves one setting; returns an error message, or "" when saved. */
  savePersonal: (key: string, value: Value) => Promise<string>;
  saveBoard: (key: string, value: Value) => Promise<string>;
  resetPersonal: () => Promise<string>;
  resetBoard: () => Promise<string>;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

let tab: "you" | "board" = remember.get("wallmap-settings-tab", "you") === "board" ? "board" : "you";

export function openSheet(root: HTMLElement, hooks: SheetHooks, onClose: () => void): { refresh: () => void; close: () => void } {
  const close = () => {
    root.classList.remove("open");
    onClose();
  };

  const control = (spec: Spec, value: Value, save: (v: Value) => Promise<string>, note: HTMLElement): HTMLElement => {
    const f = spec.field;
    const commit = async (v: Value) => {
      const error = await save(v);
      note.textContent = error;
      note.classList.toggle("error", error !== "");
    };
    if (f.type === "bool") {
      const label = el("label", "", "switch");
      const box = el("input");
      box.type = "checkbox";
      box.checked = value === true;
      box.setAttribute("aria-label", spec.label);
      box.addEventListener("change", () => void commit(box.checked));
      label.append(box, el("span", "", "track"));
      return label;
    }
    if (f.type === "enum") {
      if (f.choices.length > 4) {
        const sel = el("select");
        for (const c of f.choices) sel.append(new Option(c.label, c.value));
        sel.value = String(value);
        sel.setAttribute("aria-label", spec.label);
        sel.addEventListener("change", () => void commit(sel.value));
        return sel;
      }
      const group = el("div", "", "seg");
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", spec.label);
      for (const c of f.choices) {
        const b = el("button", c.label, "segbtn");
        b.type = "button";
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(c.value === value));
        b.classList.toggle("on", c.value === value);
        b.addEventListener("click", () => void commit(c.value));
        group.append(b);
      }
      return group;
    }
    if (f.type === "palette") {
      // Automatic, or one colour
      const group = el("div", "", "seg");
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", spec.label);
      const auto = el("button", "Automatic", "segbtn");
      auto.type = "button";
      auto.setAttribute("role", "radio");
      auto.setAttribute("aria-checked", String(value === "auto"));
      auto.classList.toggle("on", value === "auto");
      auto.addEventListener("click", () => void commit("auto"));
      const pick = el("input");
      pick.type = "color";
      pick.value = value === "auto" ? "#c9b58a" : String(value).toLowerCase();
      pick.setAttribute("aria-label", `${spec.label}: choose one colour`);
      pick.title = "One colour for every Placeholder Image";
      pick.addEventListener("change", () => void commit(pick.value));
      group.append(auto, pick);
      return group;
    }
    const input = f.type === "text" && f.multiline ? el("textarea") : el("input");
    if (input instanceof HTMLTextAreaElement) input.rows = 3;
    input.value = String(value);
    input.setAttribute("aria-label", spec.label);
    input.addEventListener("change", () => void commit(input.value));
    return input;
  };

  const render = () => {
    const cfg = hooks.get();
    root.replaceChildren();
    if (!cfg) {
      root.append(el("p", "Settings are not available yet."));
      return;
    }
    const head = el("div", "", "shead");
    head.append(el("h2", "Settings"));
    const x = el("button", "Close", "btn small");
    x.type = "button";
    x.addEventListener("click", close);
    head.append(x);
    const tabs = el("div", "", "tabs");
    tabs.setAttribute("role", "tablist");
    for (const [id, text] of [["you", "You"], ["board", "This Board"]] as const) {
      const t = el("button", text, "tabbtn");
      t.type = "button";
      t.setAttribute("role", "tab");
      t.setAttribute("aria-selected", String(tab === id));
      t.classList.toggle("on", tab === id);
      t.addEventListener("click", () => {
        tab = id;
        remember.set("wallmap-settings-tab", id);
        render();
      });
      tabs.append(t);
    }
    const body = el("div", "", "sbody");
    const foot = el("div", "", "sfoot");
    if (tab === "board" && !cfg.board) {
      body.append(el("p", "Open a Board to see its settings.", "stabnote"));
    } else {
      const specs = tab === "you" ? cfg.personalSpec : cfg.boardSpec;
      body.append(el("p", tab === "you" ? "Kept for you on this computer, for every Board." : "Kept in this Board's file, and shared with anyone who opens it. Each change can be undone.", "stabnote"));
      let group = "";
      for (const [key, spec] of Object.entries(specs)) {
        if (spec.group !== group) {
          group = spec.group;
          body.append(el("h3", group));
        }
        const row = el("div", "", "srow");
        const top = el("div", "", "stop");
        const note = el("div", "", "snote");
        const value = (tab === "you" ? cfg.personal[key] : cfg.board![key]) ?? spec.default;
        const save = tab === "you" ? (v: Value) => hooks.savePersonal(key, v) : (v: Value) => hooks.saveBoard(key, v);
        top.append(el("div", spec.label, "slabel"), control(spec, value, save, note));
        row.append(top, el("div", spec.hint, "shint"), note);
        body.append(row);
      }
      const reset = el("button", "Reset to defaults", "btn");
      reset.type = "button";
      reset.addEventListener("click", async () => {
        const error = await (tab === "you" ? hooks.resetPersonal() : hooks.resetBoard());
        if (error) foot.append(el("span", error, "snote error"));
      });
      foot.append(reset);
    }
    root.append(head, tabs, body, foot);
  };

  root.classList.add("open");
  render();
  root.querySelector<HTMLElement>("button.segbtn, input, select")?.focus();
  return { refresh: render, close };
}
