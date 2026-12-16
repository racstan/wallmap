// The header's Arrange button: a small menu of patterns. Choosing one calls onPick(pattern); Escape or a click outside closes it.
const ICON = (body: string) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const r = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`;

export const PATTERN_MENU = [
  { id: "grid", label: "Grid", icon: ICON(r(4, 4, 6, 6) + r(14, 4, 6, 6) + r(4, 14, 6, 6) + r(14, 14, 6, 6)) },
  { id: "rectangle", label: "Rectangle", icon: ICON(r(2.5, 5, 5, 5) + r(9.5, 5, 5, 5) + r(16.5, 5, 5, 5) + r(2.5, 14, 5, 5) + r(9.5, 14, 5, 5) + r(16.5, 14, 5, 5)) },
  { id: "row", label: "Row", icon: ICON(r(2, 8, 5, 8) + r(9.5, 8, 5, 8) + r(17, 8, 5, 8)) },
  { id: "column", label: "Column", icon: ICON(r(8, 2, 8, 5) + r(8, 9.5, 8, 5) + r(8, 17, 8, 5)) },
  { id: "circle", label: "Circle", icon: ICON(r(9.5, 2.5, 5, 5) + r(16, 9.5, 5, 5) + r(9.5, 16.5, 5, 5) + r(3, 9.5, 5, 5)) },
  { id: "triangle", label: "Triangle", icon: ICON(r(9.5, 3, 5, 5) + r(6.5, 10, 5, 5) + r(12.5, 10, 5, 5) + r(3.5, 17, 5, 5) + r(9.5, 17, 5, 5) + r(15.5, 17, 5, 5)) },
] as const;

export function mountArrange(box: HTMLElement, button: HTMLElement, onPick: (pattern: string) => void): void {
  const menu = document.createElement("div");
  menu.className = "arrange-pop";
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Arrange in a pattern");
  for (const p of PATTERN_MENU) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "arrange-item";
    item.setAttribute("role", "menuitem");
    item.dataset.pattern = p.id;
    item.innerHTML = `${p.icon}<span>${p.label}</span>`;
    item.addEventListener("click", () => {
      setOpen(false);
      onPick(p.id);
    });
    menu.append(item);
  }
  box.append(menu);
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");

  function setOpen(open: boolean): void {
    menu.hidden = !open;
    button.classList.toggle("on", open);
    button.setAttribute("aria-expanded", String(open));
  }
  button.addEventListener("click", () => setOpen(menu.hidden));
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !menu.hidden) {
        setOpen(false);
        e.stopPropagation();
      }
    },
    true,
  );
  addEventListener("mousedown", (e) => {
    if (!menu.hidden && !box.contains(e.target as Node)) setOpen(false);
  });
}
