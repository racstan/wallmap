// The Image panel (right-hand): edit an Image's Caption and Description, choose its colour, give or replace its picture, see and
// edit its Links, and manage its Stack. Every save is one Change; the panel then says "Saved." with an Undo
// button. Also the "+ Add Image" form and the panels for several Images and for one Link.
import { TILE_COLOURS } from "../model/colour.js";
import type { SceneData, SceneImage } from "./geometry.js";

export interface Op {
  op: string;
  [key: string]: unknown;
}

export interface PanelDeps {
  scene: () => SceneData | null;
  selection: () => number[];
  selectedLink: () => number | null;
  adding: () => boolean;
  /** Runs ops as one Change; true when saved. */
  send: (ops: Op[], opts?: { select?: number[]; note?: string }) => Promise<boolean>;
  uploadPicture: (id: number, file: File) => Promise<void>;
  /** Play/Pause of an animated picture or video, for this page session (the setting Moving Images decides until it is pressed). */
  moving: { isPlaying: (pictureId: number) => boolean; toggle: (pictureId: number) => void };
  addFiles: (files: File[]) => Promise<void>;
  addPlaceholder: (caption: string) => Promise<void>;
  undo: () => Promise<void>;
  deselect: () => void;
  focusImage: (id: number) => void;
  toast: (text: string, error?: boolean) => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

const name = (i: { caption: string; id: number } | undefined) => (i ? i.caption || `Image ${i.id}` : "(gone)");

export function createPanel(root: HTMLElement, deps: PanelDeps): { render: (force?: boolean) => void; note: (text: string, error?: boolean) => void; has: () => boolean } {
  let lastKey = "";
  let noteText = "";
  let noteError = false;
  let noteEl: HTMLElement | null = null;
  let titleEl: HTMLElement | null = null;

  const paintNote = () => {
    if (!noteEl) return;
    noteEl.replaceChildren();
    noteEl.classList.toggle("show", noteText !== "");
    noteEl.classList.toggle("error", noteError);
    if (!noteText) return;
    noteEl.append(el("span", noteText));
    if (!noteError) {
      const undo = el("button", "Undo", "btn");
      undo.type = "button";
      undo.addEventListener("click", () => {
        noteText = "";
        void deps.undo();
      });
      noteEl.append(undo);
    }
  };
  const note = (text: string, error = false) => {
    noteText = text;
    noteError = error;
    paintNote();
  };

  /** Runs one write and says "Saved." (the Undo button is beside it). */
  const save = async (ops: Op[], opts: { select?: number[]; note?: string } = {}) => {
    const ok = await deps.send(ops, { ...opts, note: opts.note ?? "Saved." });
    if (!ok) note("That did not save.", true);
  };

  const field = (label: string, ...kids: Node[]) => {
    const g = el("section", "", "group");
    g.append(el("div", label, "caps"), ...kids);
    return g;
  };
  /** The top of a panel: title, a small kind/ID line under it, and the round × that closes it. */
  const head = (title: string, kind: string): HTMLElement => {
    const h = el("div", "", "phead");
    const t = el("div", "", "ptitle");
    const h2 = el("h2", title);
    t.append(h2, el("div", kind, "caps"));
    h.append(t, closer());
    titleEl = h2;
    return h;
  };
  /** A quiet red text button at the foot of a panel. */
  const danger = (text: string, onClick: () => void) => {
    const g = el("div", "", "pfoot");
    g.append(button(text, onClick, "plink danger"));
    return g;
  };
  const button = (text: string, onClick: () => void, cls = "btn small") => {
    const b = el("button", text, cls);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  const textInput = (value: string, placeholder: string, aria: string) => {
    const i = el("input");
    i.type = "text";
    i.value = value;
    i.placeholder = placeholder;
    i.autocomplete = "off";
    i.setAttribute("aria-label", aria);
    return i;
  };
  const filePicker = (label: string, multiple: boolean, onFiles: (files: File[]) => void) => {
    const input = el("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm";
    input.multiple = multiple;
    input.hidden = true;
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])];
      input.value = "";
      if (files.length) onFiles(files);
    });
    const b = button(label, () => input.click());
    const wrap = el("span");
    wrap.append(b, input);
    return wrap;
  };

  const closer = () => {
    const b = el("button", "×", "closer");
    b.type = "button";
    b.title = "Close (Esc)";
    b.setAttribute("aria-label", "Close");
    b.addEventListener("click", deps.deselect);
    return b;
  };

  function addForm(): HTMLElement[] {
    const input = textInput("", "A Caption, such as Socrates", "Caption of the new Image");
    const add = button("Add", () => {
      const text = input.value;
      input.value = "";
      if (text.trim()) void deps.addPlaceholder(text);
    }, "btn primary small");
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") add.click();
    });
    const row = el("div", "", "row");
    row.append(input, add);
    queueMicrotask(() => input.focus());
    const pics = filePicker("Choose pictures or videos…", true, (files) => void deps.addFiles(files));
    pics.classList.add("pdrop");
    pics.append(el("span", "or drop or paste them onto the Wall", "hintline"));
    return [
      head("New Image", "Add to this Wall"),
      field("Placeholder Image", row, el("p", "A coloured tile with its Caption on it. You can give it a picture later.", "hintline")),
      field("Pictures", pics),
    ];
  }

  function imagePanel(i: SceneImage, scene: SceneData): HTMLElement[] {
    const placeholder = i.pictureId === null;
    const out: HTMLElement[] = [head(name(i), `${placeholder ? "Placeholder Image" : i.moving === "video" ? "Video" : "Image"} #${i.id}`)];

    // the picture first, as a preview, with its few actions under it
    if (!placeholder) {
      const pic = el("div", "", "ppreview");
      if (i.moving === "video") {
        const vid = el("video", "", "thumb");
        vid.src = `/api/picture/${i.pictureId}`;
        vid.muted = true;
        vid.preload = "metadata";
        vid.setAttribute("aria-label", "Video");
        pic.append(vid);
      } else {
        const img = el("img", "", "thumb");
        img.src = `/api/picture/${i.pictureId}`;
        img.alt = "";
        pic.append(img);
      }
      const acts = el("div", "", "btns");
      if (i.moving) {
        const pid = i.pictureId!;
        const play = button(deps.moving.isPlaying(pid) ? "Pause" : "Play", () => deps.moving.toggle(pid));
        play.title = "Overrides the Moving Images setting for this picture until the page reloads";
        acts.append(play);
      }
      acts.append(filePicker("Replace…", false, (files) => void deps.uploadPicture(i.id, files[0]!)));
      pic.append(acts);
      out.push(pic);
    }

    // Caption
    const cap = textInput(i.caption, placeholder ? "Caption (shown on the tile)" : "Caption", "Caption");
    cap.addEventListener("change", () => {
      const text = cap.value.trim();
      if (text === i.caption) return;
      if (placeholder && !text) {
        cap.value = i.caption;
        note("A Placeholder Image needs a Caption.", true);
        return;
      }
      void save([{ op: "caption", image: i.id, caption: text }]);
    });
    out.push(field("Caption", cap));

    // Description: the longer text; one Change when you leave the box or press Ctrl+Enter
    const desc = el("textarea");
    desc.value = i.description;
    desc.rows = 5;
    desc.placeholder = "A longer description (optional)";
    desc.setAttribute("aria-label", "Description");
    let saved = i.description;
    const commit = () => {
      const text = desc.value.trim();
      if (text === saved.trim()) return;
      saved = text;
      void save([{ op: "description", image: i.id, description: text }]);
    };
    desc.addEventListener("blur", commit);
    desc.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        commit();
      }
    });
    const descGroup = field("Description", desc, el("p", "Saves when you click away (or Ctrl+Enter). Only the Caption shows on the Wall.", "hintline"));
    out.push(descGroup);

    // Colour (the tile of a Placeholder Image)
    if (placeholder) {
      const sw = el("div", "", "swatches");
      const auto = el("button", "", "swatch auto");
      auto.type = "button";
      auto.title = "Automatic";
      auto.setAttribute("aria-label", "Automatic colour");
      auto.classList.toggle("on", i.color === null);
      auto.addEventListener("click", () => void save([{ op: "color", image: i.id }]));
      sw.append(auto);
      for (const c of TILE_COLOURS) {
        const b = el("button", "", "swatch");
        b.type = "button";
        b.style.background = c;
        b.title = c;
        b.setAttribute("aria-label", `Colour ${c}`);
        b.classList.toggle("on", i.color?.toUpperCase() === c.toUpperCase());
        b.addEventListener("click", () => void save([{ op: "color", image: i.id, color: c }]));
        sw.append(b);
      }
      const custom = el("input", "", "custom");
      custom.type = "color";
      custom.value = (i.color ?? "#c9b58a").toLowerCase();
      custom.title = "Another colour";
      custom.setAttribute("aria-label", "Another colour");
      custom.addEventListener("change", () => void save([{ op: "color", image: i.id, color: custom.value }]));
      sw.append(custom);
      out.push(field("Colour", sw));
    }

    // a Placeholder Image can be given a picture
    if (placeholder) {
      const pick = filePicker("Choose a picture…", false, (files) => void deps.uploadPicture(i.id, files[0]!));
      pick.classList.add("pdrop");
      pick.append(el("span", "It keeps its place, size, Stack and Links.", "hintline"));
      out.push(field("Picture", pick));
    }

    // Links
    const links = scene.links.filter((l) => l.from === i.id || l.to === i.id);
    const lg = el("div");
    if (links.length === 0) lg.append(el("p", "No Links. Drag from this Image's edge dot to another Image to draw one."));
    for (const l of links) {
      const outgoing = l.from === i.id;
      const other = scene.images.find((x) => x.id === (outgoing ? l.to : l.from));
      const row = el("div", "", "linkrow");
      const to = el("div", "", "to");
      const who = el("b", name(other));
      who.style.cursor = "pointer";
      who.title = "Show this Image";
      who.addEventListener("click", () => other && deps.focusImage(other.id));
      const x = el("button", "×", "x");
      x.type = "button";
      x.title = "Remove this Link";
      x.setAttribute("aria-label", "Remove this Link");
      x.addEventListener("click", () => void save([{ op: "unlink", from: l.from, to: l.to }], { select: [i.id] }));
      to.append(el("span", outgoing ? "to" : "from", "dir"), who, x);
      const label = textInput(l.label, "Label, such as teacher of", "Link label");
      label.addEventListener("change", () => {
        if (label.value.trim() !== l.label) void save([{ op: "update_link", link: l.id, label: label.value }]);
      });
      row.append(to, label);
      lg.append(row);
    }
    out.push(field(links.length ? `Links · ${links.length}` : "Links", lg));

    // Stack
    const sg = el("div");
    const stack = i.stackId !== null ? scene.stacks.find((s) => s.id === i.stackId) : undefined;
    if (stack) {
      sg.append(el("p", `In the Stack "${stack.name}" with ${stack.members.length - 1} other Image${stack.members.length === 2 ? "" : "s"}, ${stack.fanned ? "fanned out" : "gathered"}.`));
      const btns = el("div", "", "btns");
      btns.append(
        button(stack.fanned ? "Gather" : "Fan out", () => void save([{ op: stack.fanned ? "stack_gather" : "stack_fan", stack: stack.id }])),
        button("Leave Stack", () => void save([{ op: "stack_remove", images: [i.id] }], { select: [i.id] })),
      );
      if (!stack.fanned && stack.top !== i.id) btns.append(button("Put on top", () => void save([{ op: "stack_top", stack: stack.id, image: i.id }])));
      sg.append(btns);
    } else if (scene.stacks.length > 0) {
      sg.append(el("p", "Not in a Stack."));
      const pick = el("select");
      pick.setAttribute("aria-label", "Stack to join");
      for (const s of scene.stacks) pick.append(new Option(`${s.name} (${s.members.length})`, String(s.id)));
      const row = el("div", "", "row");
      row.append(pick, button("Add to Stack", () => void save([{ op: "stack_add", stack: Number(pick.value), images: [i.id] }], { select: [i.id] })));
      sg.append(row);
    } else sg.append(el("p", "Not in a Stack. Select two or more Images (shift-click) and press Make Stack."));
    out.push(field("Stack", sg));

    // Delete
    out.push(danger(placeholder ? "Delete this Placeholder Image" : "Delete this Image", () => void save([{ op: "remove", images: [i.id] }], { note: "Deleted." })));
    return out;
  }

  function manyPanel(images: SceneImage[], scene: SceneData): HTMLElement[] {
    const out: HTMLElement[] = [head(`${images.length} Images`, "Selected"), el("p", "Shift-click adds or removes an Image. Dragging moves them together.", "hintline")];
    const ids = images.map((i) => i.id);
    if (images.every((i) => i.stackId === null)) {
      const input = textInput(`Stack ${scene.stacks.length + 1}`, "Name of the Stack", "Name of the Stack");
      const row = el("div", "", "row");
      row.append(input, button("Make Stack", () => input.value.trim() && void save([{ op: "stack_create", name: input.value.trim(), images: ids }], { select: ids })));
      out.push(field("Stack", row));
    }
    out.push(danger(`Delete these ${images.length} Images`, () => void save([{ op: "remove", images: ids }], { note: "Deleted." })));
    return out;
  }

  function linkPanel(id: number, scene: SceneData): HTMLElement[] {
    const l = scene.links.find((x) => x.id === id);
    if (!l) return [];
    const a = scene.images.find((x) => x.id === l.from);
    const b = scene.images.find((x) => x.id === l.to);
    const label = textInput(l.label, "Label, such as teacher of", "Link label");
    label.addEventListener("change", () => {
      if (label.value.trim() !== l.label) void save([{ op: "update_link", link: l.id, label: label.value }]);
    });
    const ends = el("div", "", "pends");
    for (const [kind, img] of [["From", a], ["To", b]] as const) {
      const r = el("button", "", "pend");
      r.type = "button";
      r.title = "Show this Image";
      r.append(el("span", kind, "dir"), el("b", name(img)));
      r.addEventListener("click", () => img && deps.focusImage(img.id));
      ends.append(r);
    }
    return [
      head(`${name(a)} → ${name(b)}`, `Link L${l.id}`),
      field("Label", label, el("p", "Shown on the Link's line on the Wall.", "hintline")),
      field("Joins", ends),
      danger("Delete this Link", () => void save([{ op: "unlink", from: l.from, to: l.to }], { note: "Deleted." })),
    ];
  }

  const render = (force = false) => {
    const scene = deps.scene();
    const ids = deps.selection();
    const link = deps.selectedLink();
    const adding = deps.adding();
    const key = `${scene?.key}|${ids.join(",")}|${link}|${adding}`;
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement;
    if (!force && key === lastKey && typing && root.contains(active)) {
      // a form that is open is not redrawn by a live reload; only the title and the note follow
      const one = ids.length === 1 ? scene?.images.find((x) => x.id === ids[0]) : undefined;
      if (titleEl && one) titleEl.textContent = name(one);
      paintNote();
      return;
    }
    const other = key.split("|").slice(1).join("|") !== lastKey.split("|").slice(1).join("|");
    if (key !== lastKey) noteText = ""; // a different thing is shown: the old "Saved." does not belong to it
    lastKey = key;
    titleEl = null;
    let kids: HTMLElement[] = [];
    if (scene) {
      if (adding && ids.length === 0 && link === null) kids = addForm();
      else if (ids.length === 1) {
        const i = scene.images.find((x) => x.id === ids[0]);
        if (i) kids = imagePanel(i, scene);
      } else if (ids.length > 1) kids = manyPanel(ids.map((id) => scene.images.find((x) => x.id === id)).filter((x): x is SceneImage => !!x), scene);
      else if (link !== null) kids = linkPanel(link, scene);
    }
    noteEl = el("div", "", "pnote");
    noteEl.setAttribute("role", "status");
    root.replaceChildren(...kids, noteEl);
    if (other) root.scrollTop = 0; // another Image, Link or form starts at the top
    root.classList.toggle("open", kids.length > 0);
    paintNote();
  };

  return { render, note, has: () => root.classList.contains("open") };
}
