// The pair view: what a phone shows when it opens /pair on the network listener (or has no valid device cookie).
// A code (prefilled from the address's #fragment), a name for this device, and Pair. See docs/adr/0005-mobile-companion-pwa.md.
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** A friendly default name from the browser's user agent. */
export function deviceName(ua = navigator.userAgent): string {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  return "Phone";
}

/** "abcd-efgh", " ABCD EFGH " and "ABCDEFGH" all give "ABCDEFGH"; the server checks the rest. */
export const cleanCode = (text: string): string => text.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

export function showPair(root: HTMLElement): void {
  document.body.classList.add("pairing");
  root.hidden = false;
  root.replaceChildren();
  document.title = "Pair this phone · Wallmap";
  const box = el("form", "", "pairbox");
  box.noValidate = true;
  const logo = el("img", "", "pairlogo");
  logo.src = "/brand/logo.png";
  logo.alt = "";
  logo.width = 56;
  logo.height = 56;
  const h = el("h1", "Pair this phone");
  const lead = el("p", "On your computer, open Wallmap, then Settings → Phone → Pair a phone. Type the code it shows.", "pairlead");
  const codeLabel = el("label", "Code", "pairlabel");
  const code = el("input", "", "paircode");
  code.type = "text";
  code.inputMode = "text";
  code.autocomplete = "off";
  code.autocapitalize = "characters";
  code.spellcheck = false;
  code.placeholder = "ABCD-EFGH";
  code.maxLength = 16;
  code.setAttribute("aria-label", "Pairing code");
  const fromHash = cleanCode(decodeURIComponent(location.hash.slice(1)));
  if (fromHash) {
    code.value = fromHash.length === 8 ? `${fromHash.slice(0, 4)}-${fromHash.slice(4)}` : fromHash;
    history.replaceState(null, "", location.pathname); // the code leaves the address bar and history
  }
  codeLabel.append(code);
  const nameLabel = el("label", "Name of this device", "pairlabel");
  const name = el("input", "", "pairname");
  name.type = "text";
  name.autocomplete = "off";
  name.maxLength = 60;
  name.value = deviceName();
  nameLabel.append(name);
  const go = el("button", "Pair", "btn primary pairgo");
  go.type = "submit";
  const note = el("p", "", "pairnote");
  note.setAttribute("role", "status");
  box.append(logo, h, lead, codeLabel, nameLabel, go, note);
  root.append(box);

  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    const value = cleanCode(code.value);
    if (value.length !== 8) {
      note.textContent = "The code has 8 letters and numbers, like ABCD-EFGH.";
      note.classList.add("error");
      return;
    }
    go.disabled = true;
    note.classList.remove("error");
    note.textContent = "Pairing…";
    try {
      const res = await fetch("/api/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: value, name: name.value.trim() || deviceName() }) });
      if (res.ok) {
        location.replace("/");
        return;
      }
      const message = await res.json().then((b: { error?: string }) => b.error, () => undefined);
      note.textContent = message ?? `The computer answered ${res.status}.`;
    } catch {
      note.textContent = "Could not reach the computer. Check that it is on, Wallmap is running and you are on the same Wi-Fi.";
    }
    note.classList.add("error");
    go.disabled = false;
  });
  (code.value ? name : code).focus();
}
