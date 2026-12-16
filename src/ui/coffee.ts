// The header's coffee button: a click opens a small popover with a line about supporting Wallmap and two
// buttons that open in a new tab. Escape or a click outside closes it. (Copied from Progressor's Coffee.tsx in plain TS.)
export const SUPPORT_LINE = "Wallmap is free for personal and noncommercial use. If it helps you, a coffee or a GitHub sponsorship keeps it going.";
export const SUPPORT_URL = "https://buymeacoffee.com/rachitasthana";
export const SPONSORS_URL = "https://github.com/sponsors/racstan";

const CUP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 11h1.5a2.5 2.5 0 0 1 0 5H15.5M8 3.5v2.5M11 3.5v2.5M14 3.5v2.5"/></svg>';

export function mountCoffee(box: HTMLElement): void {
  const button = document.createElement("button");
  button.className = "btn icon ghost coffee-btn";
  button.id = "coffeebtn";
  button.type = "button";
  button.title = "Buy me a coffee";
  button.setAttribute("aria-label", "Buy me a coffee");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = CUP;

  const pop = document.createElement("div");
  pop.className = "coffee-pop";
  pop.id = "coffeepop";
  pop.hidden = true;
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Buy me a coffee");
  const line = document.createElement("p");
  line.textContent = SUPPORT_LINE;
  const go = document.createElement("div");
  go.className = "coffee-go";
  const link = (text: string, href: string, cls: string) => {
    const a = document.createElement("a");
    a.className = cls;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = text;
    a.addEventListener("click", () => setOpen(false));
    return a;
  };
  go.append(link("Buy me a coffee", SUPPORT_URL, "btn small primary"), link("GitHub Sponsors", SPONSORS_URL, "btn small"));
  pop.append(line, go);
  box.append(button, pop);

  function setOpen(open: boolean): void {
    pop.hidden = !open;
    button.classList.toggle("on", open);
    button.setAttribute("aria-expanded", String(open));
  }
  button.addEventListener("click", () => setOpen(pop.hidden));
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !pop.hidden) {
        setOpen(false);
        e.stopPropagation(); // closing the popover is all Escape does this time
      }
    },
    true,
  );
  addEventListener("mousedown", (e) => {
    if (!pop.hidden && !box.contains(e.target as Node)) setOpen(false);
  });
}
