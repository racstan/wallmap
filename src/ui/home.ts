// The home page: Recent Walls, New Wall, Open a Wall, Import JSON Canvas, and Stop Wallmap. It is shown
// when no Wall is open, and again from the header's Walls button. Sections are collapsible and remember
// whether they were open.
import { get, post, upload } from "./api.js";
import { remember } from "./prefs.js";

interface HomeData {
  folder: string;
  defaultFolder: string;
  folderExists: boolean;
  files: { name: string; path: string; modified: string }[];
  recent: { path: string; name: string; at: string | null; exists: boolean; open: boolean }[];
  current: string;
  currentName: string;
}

export interface HomeContext {
  /** The page switched Wall (or is about to): load it afresh. */
  switched: () => void;
  /** Leaves the home page for the Wall already open (absent when none is). */
  back?: () => void;
  stop: () => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** A collapsible section whose open/closed choice is remembered. */
function section(id: string, title: string, openByDefault: boolean): { root: HTMLDetailsElement; body: HTMLElement } {
  const root = el("details", "", "hsection");
  const key = `wallmap-home-${id}`;
  root.open = remember.get(key, openByDefault ? "open" : "closed") === "open";
  const summary = el("summary");
  summary.append(el("h2", title));
  const body = el("div", "", "hbody");
  root.append(summary, body);
  root.addEventListener("toggle", () => remember.set(key, root.open ? "open" : "closed"));
  return { root, body };
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

export async function openHome(root: HTMLElement, ctx: HomeContext): Promise<void> {
  root.classList.add("open");
  let data: HomeData;
  try {
    data = await get<HomeData>("/api/home");
  } catch {
    root.replaceChildren(el("p", "Wallmap could not load the home page. Reload to try again.", "hnote"));
    return;
  }
  const status = el("p", "", "hnote");
  status.setAttribute("role", "status");
  const say = (text: string, error = false) => {
    status.textContent = text;
    status.classList.toggle("error", error);
  };

  const top = el("div", "", "htop");
  const brand = el("div");
  const mark = document.createElement("img");
  mark.src = "/brand/logo.png";
  mark.alt = "";
  const title = el("div", "", "hlogo");
  title.append(mark, el("h1", "Wallmap", "hbrand"));
  brand.append(title, el("p", "Walls of Images, kept on this computer.", "hsub"));
  const topButtons = el("div", "", "hbtns");
  if (ctx.back) {
    const back = el("button", `Back to ${data.currentName || "your Wall"}`, "btn");
    back.addEventListener("click", ctx.back);
    topButtons.append(back);
  }
  const stopBtn = el("button", "Stop Wallmap", "btn");
  stopBtn.title = "Stops Wallmap on this computer. Your Walls stay as they are.";
  stopBtn.addEventListener("click", ctx.stop);
  topButtons.append(stopBtn);
  top.append(brand, topButtons);

  const openPath = async (path: string) => {
    say("Opening…");
    try {
      await post("/api/home/open", { path });
      ctx.switched();
    } catch (e) {
      say((e as Error).message, true);
    }
  };

  // ---- Recent Walls
  const recent = section("recent", "Recent Walls", true);
  if (data.recent.length === 0) recent.body.append(el("p", "No Walls yet. Make one below, or import a JSON Canvas file.", "hnote"));
  for (const t of data.recent) {
    const row = el("div", "", "hrow");
    const text = el("div", "", "htext");
    text.append(el("b", t.name), el("span", t.path, "hpath"));
    const meta = el("span", t.exists ? (t.at ? `Opened ${when(t.at)}` : "") : "Missing: the file is not there", "hmeta");
    if (!t.exists) meta.classList.add("missing");
    text.append(meta);
    row.append(text);
    if (t.open) row.append(el("span", "Open now", "hmeta"));
    else {
      const b = el("button", "Open", "btn");
      b.disabled = !t.exists;
      b.addEventListener("click", () => void openPath(t.path));
      row.append(b);
    }
    recent.body.append(row);
  }

  // ---- New Wall
  const made = section("new", "New Wall", data.recent.length === 0);
  const nameIn = el("input");
  nameIn.placeholder = "Name, such as Greek philosophers";
  nameIn.setAttribute("aria-label", "Name of the new Wall");
  nameIn.autocomplete = "off";
  const where = el("p", `Saved in ${data.folder}`, "hnote");
  const folderIn = el("input");
  folderIn.value = data.folder;
  folderIn.setAttribute("aria-label", "Folder for your Walls");
  const folderRow = el("div", "", "hline");
  folderRow.style.display = "none";
  const saveFolder = el("button", "Use this folder", "btn");
  const resetFolder = el("button", "Back to Documents\\Wallmap", "btn");
  folderRow.append(folderIn, saveFolder, resetFolder);
  const changeFolder = el("button", "Change folder", "btn small");
  changeFolder.addEventListener("click", () => {
    folderRow.style.display = folderRow.style.display === "none" ? "flex" : "none";
  });
  const setFolder = async (value: string) => {
    try {
      await post("/api/settings/personal", { patch: { wallsFolder: value } });
      await openHome(root, ctx);
    } catch (e) {
      say((e as Error).message, true);
    }
  };
  saveFolder.addEventListener("click", () => void setFolder(folderIn.value.trim()));
  resetFolder.addEventListener("click", () => void setFolder(""));
  const create = el("button", "Make the Wall", "btn primary");
  const makeIt = async () => {
    const name = nameIn.value.trim();
    if (!name) return say("Give the Wall a name first.", true);
    create.disabled = true;
    try {
      await post("/api/home/new", { name });
      ctx.switched();
    } catch (e) {
      say((e as Error).message, true);
    }
    create.disabled = false;
  };
  create.addEventListener("click", () => void makeIt());
  nameIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void makeIt();
  });
  const nameRow = el("div", "", "hline");
  nameRow.append(nameIn, create);
  const whereRow = el("div", "", "hline");
  whereRow.append(where, changeFolder);
  made.body.append(nameRow, whereRow, folderRow);

  // ---- Open a Wall
  const opener = section("open", "Open a Wall", false);
  opener.body.append(el("p", `Walls in ${data.folder}`, "hnote"));
  if (data.files.length === 0) opener.body.append(el("p", "No Wall files in that folder yet.", "hnote"));
  for (const f of data.files) {
    const row = el("div", "", "hrow");
    const text = el("div", "", "htext");
    text.append(el("b", f.name), el("span", `Changed ${when(f.modified)}`, "hmeta"));
    const b = el("button", "Open", "btn");
    b.addEventListener("click", () => void openPath(f.path));
    row.append(text, b);
    opener.body.append(row);
  }
  const pathIn = el("input");
  pathIn.placeholder = "Or the full path of a .wallmap file";
  pathIn.setAttribute("aria-label", "Full path of a Wall file");
  const pathGo = el("button", "Open", "btn");
  pathGo.addEventListener("click", () => {
    if (pathIn.value.trim()) void openPath(pathIn.value.trim().replace(/^"|"$/g, ""));
  });
  pathIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") pathGo.click();
  });
  const pathRow = el("div", "", "hline");
  pathRow.style.marginTop = "14px";
  pathRow.append(pathIn, pathGo);
  opener.body.append(pathRow);

  // ---- Import JSON Canvas
  const imp = section("import", "Import JSON Canvas", false);
  imp.body.append(el("p", "Reads a .canvas file (JSON Canvas 1.0, as Obsidian writes) into a new Wall. Pictures a file points to by path are not carried over; those Images become Placeholder Images.", "hnote"));
  const file = el("input");
  file.type = "file";
  file.accept = ".canvas,.json,application/json";
  file.setAttribute("aria-label", "JSON Canvas file");
  const go = el("button", "Import", "btn primary");
  const report = el("pre", "", "hreport");
  report.style.display = "none";
  const cont = el("button", "Open the new Wall", "btn primary");
  cont.style.display = "none";
  go.addEventListener("click", async () => {
    const f = file.files?.[0];
    if (!f) return say("Choose a .canvas file first.", true);
    go.disabled = true;
    say("Importing…");
    try {
      const r = await upload<{ name: string; path: string; report: string }>("/api/home/import", f, { "x-wallmap-filename": encodeURIComponent(f.name) });
      say(`Made "${r.name}" in ${data.folder}.`);
      report.textContent = r.report;
      report.style.display = "block";
      cont.style.display = "inline-block";
      cont.onclick = () => void openPath(r.path);
    } catch (e) {
      say((e as Error).message, true);
    }
    go.disabled = false;
  });
  const impRow = el("div", "", "hline");
  impRow.append(file, go);
  imp.body.append(impRow, report, cont);

  const page = el("div", "", "hpage");
  page.append(top, status, recent.root, made.root, opener.root, imp.root);
  root.replaceChildren(page);
  if (data.recent.length === 0) nameIn.focus();
}
