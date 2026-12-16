// The "Phone" tab of Settings (computer only): the sharing switch, the address, "Pair a phone" with its QR code and
// one-time code, and the paired devices. The routes it calls are loopback-only, so the tab is hidden on a phone.
import { get, post } from "./api.js";
import { qrMatrix, qrSvg } from "./qr.js";

interface Device {
  id: string;
  name: string;
  createdAt: number | string;
  lastSeen: number | string | null;
}
interface DevicesInfo {
  sharing: boolean;
  listening: boolean;
  port: number | null;
  addresses: string[];
  error: string | null;
  devices: Device[];
  pending: { code: string; expiresAt: number; urls: string[] } | null;
}

/** Whether this page is on the computer itself (the network listener refuses the device routes). */
export const onThisComputer = (): boolean => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(location.hostname);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

const when = (v: number | string | null): string => {
  if (v === null || v === undefined || v === "") return "never";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "unknown" : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

let timer = 0;
let generation = 0;
let chosenUrl = 0;

/** Stops the countdown and drops answers still on their way (call before a re-render and when the sheet closes). */
export function leavePhoneTab(): void {
  generation++;
  window.clearInterval(timer);
  timer = 0;
}

/** Fills `body` with the tab. `sharingSwitch` is the ordinary control for the shareOnNetwork setting. */
export function renderPhoneTab(body: HTMLElement, sharingSwitch: HTMLElement, hint: string): void {
  leavePhoneTab();
  const sharingRow = el("div", "", "srow");
  const top = el("div", "", "stop");
  top.append(el("div", "Share on the home network", "slabel"), sharingSwitch);
  sharingRow.append(top, el("div", hint, "shint"));
  const rest = el("div", "", "phonebody");
  body.append(sharingRow, rest);
  rest.append(el("p", "Looking…", "stabnote"));
  const mine = generation;
  const alive = () => mine === generation;
  void get<DevicesInfo>("/api/devices").then(
    (info) => {
      if (alive()) paint(rest, info);
    },
    (e: Error) => {
      if (alive()) rest.replaceChildren(el("p", e.message, "snote error"));
    },
  );
}

function paint(root: HTMLElement, info: DevicesInfo): void {
  window.clearInterval(timer);
  root.replaceChildren();
  if (!info.sharing) {
    root.append(el("p", "Sharing is off. Turn it on to pair a phone. Phones you paired before are kept.", "stabnote"));
  } else {
    if (info.error) root.append(el("p", info.error, "snote error"));
    if (info.listening && info.port !== null) {
      const addr = el("div", "", "srow");
      addr.append(el("div", info.addresses.length > 1 ? "Addresses on your network" : "Address on your network", "slabel"));
      if (info.addresses.length === 0) addr.append(el("div", "No network address found. Connect this computer to your Wi-Fi.", "shint"));
      for (const a of info.addresses) addr.append(el("div", `http://${a}:${info.port}`, "phoneaddr"));
      root.append(addr);
    }
    const pairing = el("div", "", "srow pairing");
    const make = el("button", info.pending ? "Make a new code" : "Pair a phone", "btn primary");
    make.type = "button";
    make.disabled = !info.listening;
    const note = el("div", "", "snote");
    make.addEventListener("click", async () => {
      make.disabled = true;
      try {
        paint(root, await post<DevicesInfo>("/api/devices/pair"));
      } catch (e) {
        note.textContent = (e as Error).message;
        note.classList.add("error");
        make.disabled = false;
      }
    });
    pairing.append(make, note);
    if (info.pending) pairing.append(pendingView(info.pending, root));
    root.append(pairing);
  }
  root.append(deviceList(info, root));
}

function pendingView(p: NonNullable<DevicesInfo["pending"]>, root: HTMLElement): HTMLElement {
  const box = el("div", "", "pairpending");
  if (chosenUrl >= p.urls.length) chosenUrl = 0;
  const qr = el("div", "", "pairqr");
  qr.setAttribute("role", "img");
  qr.setAttribute("aria-label", "QR code for pairing a phone");
  const draw = () => {
    const url = p.urls[chosenUrl];
    // qrSvg output is generated here from our own matrix, never from outside text
    qr.innerHTML = url ? qrSvg(qrMatrix(url)) : "";
  };
  draw();
  if (p.urls.length > 1) {
    const pick = el("select", "", "pairpick");
    pick.setAttribute("aria-label", "Address for the QR code");
    p.urls.forEach((u, i) => pick.append(new Option(new URL(u).host, String(i))));
    pick.value = String(chosenUrl);
    pick.addEventListener("change", () => {
      chosenUrl = Number(pick.value);
      draw();
    });
    box.append(pick);
  }
  const code = el("div", p.code, "paircodebig");
  const left = el("div", "", "snote");
  box.append(qr, el("div", "Scan with the phone's camera, or open the address above and type the code:", "shint"), code, left);
  const tick = () => {
    const s = Math.max(0, Math.round((p.expiresAt - Date.now()) / 1000));
    left.textContent = s > 0 ? `Valid for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}, one use.` : "This code has expired. Make a new one.";
    code.classList.toggle("expired", s === 0);
    return s;
  };
  if (tick() > 0) {
    const mine = generation;
    timer = window.setInterval(() => {
      if (tick() === 0) {
        window.clearInterval(timer);
        void get<DevicesInfo>("/api/devices").then((i) => mine === generation && paint(root, i), () => undefined);
      }
    }, 1000);
  }
  return box;
}

function deviceList(info: DevicesInfo, root: HTMLElement): HTMLElement {
  const box = el("div", "", "devices");
  box.append(el("h3", "Paired phones"));
  if (info.devices.length === 0) box.append(el("p", "None yet.", "stabnote"));
  for (const d of info.devices) {
    const row = el("div", "", "srow devrow");
    const text = el("div", "", "devtext");
    text.append(el("b", d.name), el("span", `Paired ${when(d.createdAt)} · last seen ${when(d.lastSeen)}`, "shint"));
    const remove = el("button", "Remove", "btn small danger");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm(`Remove "${d.name}"? It will have to pair again to open Wallmap.`)) return;
      remove.disabled = true;
      try {
        paint(root, await post<DevicesInfo>("/api/devices/remove", { id: d.id }));
      } catch (e) {
        window.alert((e as Error).message);
        remove.disabled = false;
      }
    });
    row.append(text, remove);
    box.append(row);
  }
  return box;
}
