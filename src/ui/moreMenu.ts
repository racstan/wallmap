// On a phone-width header the secondary controls (Redo, Walls, History, theme, coffee) fold into a "More" menu.
// The elements themselves move (so their handlers keep working) and go back to their place on a wider window.
const FOLDED = ["redobtn", "wallsbtn", "managebtn", "theme", "coffeebox"];

export function mountMoreMenu(): void {
  const btn = document.getElementById("morebtn") as HTMLButtonElement;
  const pop = document.getElementById("morepop") as HTMLElement;
  const marks = FOLDED.map((id) => {
    const node = document.getElementById(id)!;
    const mark = document.createComment(id);
    node.before(mark);
    return { node, mark };
  });
  const narrow = matchMedia("(max-width: 600px)");
  const find = document.getElementById("find") as HTMLInputElement;
  const place = () => {
    find.placeholder = narrow.matches ? "Search" : "Search  /";
    for (const { node, mark } of marks) {
      if (narrow.matches) pop.append(node);
      else mark.after(node);
    }
    if (!narrow.matches) close();
  };
  const open = () => {
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
  };
  function close(): void {
    pop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  }
  btn.addEventListener("click", () => (pop.hidden ? open() : close()));
  document.addEventListener("pointerdown", (e) => {
    if (!pop.hidden && e.target instanceof Node && !pop.contains(e.target) && !btn.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pop.hidden) close();
  });
  // choosing Walls, History or Redo closes the menu (theme and coffee stay: they show their result in place)
  pop.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target.closest("button") : null;
    if (t && ["redobtn", "wallsbtn", "managebtn"].includes(t.id)) close();
  });
  narrow.addEventListener("change", place);
  place();
}
