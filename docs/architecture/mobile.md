# Phone companion

The phone uses Wallmap running on the computer, over home Wi-Fi, and stores no Wall data ([ADR 0005](../adr/0005-mobile-companion-pwa.md)). There is no separate phone app: it is the same page, installable and touch-friendly.

## How a phone connects

1. On the computer: Settings → **Phone** (or the desktop app's File → Pair a Phone…, which opens `#settings=phone`). Turn on **Share on the home network** (`shareOnNetwork`, a personal setting; off by default, and MCP cannot change it).
2. The server opens a second listener on `0.0.0.0:28912` (`WALLMAP_LAN_PORT` moves it; a busy port shows as an error on the tab, the loopback dashboard keeps working). Turning sharing off closes it and drops its connections; paired devices are kept.
3. **Pair a phone** makes a one-time code (8 characters, 5 minutes, one use, 5 wrong tries) and shows it with a QR code of `http://<address>:28912/pair#<code>`.
4. The phone opens that address (scan, or type the address and the code), and `/pair` posts `{ code, name }` to `/api/pair`. The answer sets the `wallmap_device` cookie (HttpOnly, SameSite=Strict, one year). `devices.json` in the Wallmap home folder keeps only the token's SHA-256 hash, the name, and when it paired and was last seen.
5. Remove on the Phone tab revokes a device: its next request gets 401 (the page goes back to `/pair`), its live-update stream and sockets are closed.

## What the network listener allows

- Host must be an IP literal or a `.local` name on the right port (421 otherwise).
- Without a device cookie: only the page's static files, `/pair`, `/api/ping` (no path or pid) and `POST /api/pair`. Every other `/api/` route is 401.
- With one: what the page does on a Wall, through the same same-site, Origin (`http://<Host>`) and session-token checks as on localhost.
- Never (403): `/api/stop`, `/api/settings/personal`, `/api/home/import`, `/api/devices*`, `/api/home/new` with a path, `/api/home/open` for a Wall not listed on the home page.

Code: `src/server/server.ts` (`isLanHost`, `applyLan`, `pairRequest`), `src/server/devices.ts`, `src/ui/qr.ts` (QR encoder, no dependency), `src/ui/pair.ts`, `src/ui/phoneTab.ts`. Page details (manifest, service worker, phone layout, bottom sheet, pinch): [ui](ui.md). Routes: [server](server.md). Tests: `test/pairing.test.ts`, `test/qr.test.ts` (decoded with the `jsqr` dev dependency).

## Limits

- Plain HTTP on the Wi-Fi; HTTPS would need a locally trusted certificate (later).
- On `http://<LAN address>` the service worker does not register (not a secure context), so Android Chrome adds a shortcut rather than a full install; iOS Add to Home Screen opens full-screen. An iOS home-screen app has its own cookies, so it asks for the code once more.
- Windows asks once to let Node or the desktop app through the firewall on private networks.
