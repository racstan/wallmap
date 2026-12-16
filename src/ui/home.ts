// The home page: a New Wall box, Recent Walls as cards, then Open a Wall file and Import JSON Canvas
// (collapsible, remembered), and Stop Wallmap in the footer. It is shown when no Wall is open, and again
// from the header's Walls button. The header above it already carries the logo and the name.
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
  brand.append(el("h1", "Your Walls", "hbrand"), el("p", "Walls of Images, kept on this computer.", "hsub"));
  top.append(brand);
  if (ctx.back) {
    const back = el("button", `← Back to ${data.currentName || "your Wall"}`, "btn");
    back.addEventListener("click", ctx.back);
    top.append(back);
  }
  const foot = el("div", "", "hfoot");
  const stopBtn = el("button", "Stop Wallmap", "hlink");
  stopBtn.title = "Stops Wallmap on this computer. Your Walls stay as they are.";
  stopBtn.addEventListener("click", ctx.stop);
  foot.append(el("span", "Wallmap runs on this computer only. Your Walls stay as they are when it stops."), stopBtn);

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
  const recent = el("section", "", "hrecent");
  recent.append(el("h2", "Recent", "hlabel"));
  if (data.recent.length === 0) recent.append(el("p", "No Walls yet. Name one above to start.", "hnote"));
  const grid = el("div", "", "hgrid");
  for (const t of data.recent) {
    const card = el(t.open || !t.exists ? "div" : "button", "", "hcard");
    if (t.open) card.classList.add("current");
    if (!t.exists) card.classList.add("gone");
    const head = el("div", "", "hcardtop");
    head.append(el("b", t.name));
    if (t.open) head.append(el("span", "Open now", "hpill"));
    const path = el("span", t.path, "hpath");
    path.title = t.path;
    const meta = el("span", t.exists ? (t.at ? `Opened ${when(t.at)}` : "") : "Missing: the file is not there", "hmeta");
    if (!t.exists) meta.classList.add("missing");
    card.append(head, path, meta);
    if (card instanceof HTMLButtonElement) {
      card.type = "button";
      card.setAttribute("aria-label", `Open ${t.name}`);
      card.addEventListener("click", () => void openPath(t.path));
    }
    grid.append(card);
  }
  recent.append(grid);

  // ---- New Wall
  const made = { root: el("section", "", "hnew"), body: el("div") };
  made.root.append(el("h2", "New Wall", "hlabel"), made.body);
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
  const changeFolder = el("button", "Change folder", "hlink");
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
      const bridge = window.wallmapDesktop;
      if (bridge) {
        // The desktop app asks where to save; cancelling does nothing.
        const path = await bridge.chooseNewWall(name);
        if (!path) {
          create.disabled = false;
          return;
        }
        await post("/api/home/new", { name, path });
      } else await post("/api/home/new", { name });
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
  const opener = section("open", "Open a Wall file", false);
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
  const bridge = window.wallmapDesktop;
  if (bridge) {
    const choose = el("button", "Choose a file…", "btn");
    choose.addEventListener("click", () => {
      void bridge.chooseWallFile().then((path) => {
        if (path) void openPath(path);
      });
    });
    opener.body.append(choose);
  }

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
  const more = el("section", "", "hmore");
  more.append(el("h2", "More ways to start", "hlabel"), opener.root, imp.root);
  page.append(top, status, made.root, recent, more, foot);
  root.replaceChildren(page);
  if (data.recent.length === 0) nameIn.focus();
}
