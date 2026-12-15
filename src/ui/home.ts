// The home page: Boards used lately, Boards in the default folder, make a new one, open a file by path.
import { get, post } from "./api.js";

interface Entry {
  path: string;
  name: string;
  at: string | null;
}
interface HomeData {
  folder: string;
  recent: Entry[];
  boards: Entry[];
  current: string;
}

const el = (tag: string, props: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElement => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
};

export async function renderHome(root: HTMLElement, open: () => void): Promise<void> {
  const data = await get<HomeData>("/api/home");
  root.replaceChildren();
  const err = el("div", { class: "err" });
  const go = async (route: string, body: unknown) => {
    try {
      await post(route, body);
      open();
    } catch (e) {
      err.textContent = (e as Error).message;
    }
  };
  const list = (entries: Entry[], empty: string) => {
    const box = el("div", { class: "boards" });
    if (entries.length === 0) box.append(el("div", { class: "none" }, empty));
    for (const b of entries) {
      const btn = el("button", { class: "board", type: "button" }, el("b", {}, b.name), el("span", {}, b.path));
      btn.addEventListener("click", () => void go("/api/home/open", { path: b.path }));
      box.append(btn);
    }
    return box;
  };
  const newName = el("input", { type: "text", placeholder: "Name of the new Board", autocomplete: "off" }) as HTMLInputElement;
  const create = el("button", { class: "btn primary", type: "button" }, "New Board");
  const filePath = el("input", { type: "text", placeholder: "Path of a .wallmap file", autocomplete: "off" }) as HTMLInputElement;
  const openFile = el("button", { class: "btn", type: "button" }, "Open");
  const makeNew = () => void go("/api/home/new", { name: newName.value });
  const openPath = () => filePath.value.trim() && void go("/api/home/open", { path: filePath.value.trim().replace(/^"|"$/g, "") });
  create.addEventListener("click", makeNew);
  openFile.addEventListener("click", openPath);
  newName.addEventListener("keydown", (e) => e.key === "Enter" && makeNew());
  filePath.addEventListener("keydown", (e) => e.key === "Enter" && openPath());
  const back = data.current ? el("button", { class: "btn", type: "button" }, "Back to the open Board") : null;
  back?.addEventListener("click", open);
  root.append(
    el(
      "div",
      { class: "page" },
      el("h2", {}, "Wallmap"),
      el("p", { class: "lead" }, "Boards of Images, kept on this computer."),
      ...(back ? [back] : []),
      el("h3", {}, "New Board"),
      el("div", { class: "row" }, newName, create),
      el("div", { class: "none", style: "margin-top:6px" }, `Saved in ${data.folder}`),
      el("h3", {}, "Recent Boards"),
      list(data.recent, "No Boards opened yet."),
      ...(data.boards.length ? [el("h3", {}, "In the Wallmap folder"), list(data.boards, "")] : []),
      el("h3", {}, "Open a file"),
      el("div", { class: "row" }, filePath, openFile),
      err,
    ),
  );
}
