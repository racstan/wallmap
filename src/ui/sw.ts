// Service worker: caches the app shell only (the page, its script, styles, fonts, icons and manifest) so the page opens
// at once and the last shell shows if the computer is briefly unreachable. Network first, cache as the fallback.
// It never touches /api/ (those requests pass straight through, uncached) and caches nothing else.
// It only registers on a secure context (https or localhost); see docs/adr/0005-mobile-companion-pwa.md.
declare const self: ServiceWorkerGlobalScope;

const CACHE = "wallmap-shell-v1";
const SHELL = new Set([
  "/",
  "/app.js",
  "/fonts.css",
  "/manifest.webmanifest",
  "/brand/logo.png",
  "/brand/icon-64.png",
  "/brand/icon-180.png",
  "/brand/icon-192.png",
  "/brand/icon-512.png",
  "/brand/icon-maskable-512.png",
]);
const isShell = (path: string) => SHELL.has(path) || path.startsWith("/fonts/");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll([...SHELL])).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  // /pair is the same index.html but must not be answered from "/" when offline: let it go to the network.
  if (!isShell(url.pathname)) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          void caches.open(CACHE).then((c) => c.put(url.pathname, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(url.pathname)) ?? Response.error()),
  );
});
