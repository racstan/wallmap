# Phone companion: an installable page served by Wallmap on the computer, over home Wi-Fi

The phone app is a companion, not a second Wallmap. It is the same dashboard page, made installable (a web app manifest and a service worker) and touch-friendly, loaded from the Wallmap server running on the user's computer over the home network. The phone stores no Wall data: a Wall is still one `.wallmap` file on the computer (ADR 0002), and the phone only works while that computer is on and Wallmap is running. No cloud, no accounts, no sync.

## Sharing on the home network is off by default

Until the user turns on the personal setting **Share on the home network** (`shareOnNetwork`), nothing changes: the server listens on 127.0.0.1 only, with the same Host, same-site, Origin and token checks as before. Personal settings cannot be changed by an AI (the MCP tools refuse them), so only the user can open Wallmap to the network, from the Settings sheet or the CLI.

When it is on, the same server opens a **second listener** on all interfaces at port **28912** (`WALLMAP_LAN_PORT` moves it). The loopback listener is untouched. Turning the setting off closes the second listener and drops every connection on it. Paired devices are kept, so turning it on again does not mean pairing again.

## Every device must pair

A request on the network listener is refused unless it carries a valid **device token**, except the pair page, the pair request and the page's static files (which hold no Wall data).

1. On the computer, the user opens **Pair a phone** (Settings, also in the desktop app's menu). The loopback server makes a **one-time code**: 8 characters from an alphabet without look-alike letters (about 40 bits), valid for 5 minutes, used once, burned after 5 wrong tries, and only one at a time. The screen shows it as text and as a QR code holding `http://<computer's address>:28912/pair#<code>`; the code is in the fragment, so it never reaches a server log.
2. The phone opens that address (by scanning, or by typing the address and the code) and sends the code with a device name it chooses.
3. The server answers with a random 32-byte **device token** in a cookie (`HttpOnly`, `SameSite=Strict`, one year). Only a SHA-256 hash of the token is kept, in `devices.json` in the Wallmap home folder, with the device's name, when it paired and when it was last seen.

Devices can be **removed** in the same screen. A removed device's next request is refused and its open live-update connection is closed.

## The existing checks stay on every request

On the network listener the Host header must be an IP address or a `.local` name (so a DNS-rebinding page cannot reach it under another name), reads still need `Sec-Fetch-Site` not to be cross-site, and writes still need this listener's own `Origin` and the session token from `/api/session`, which is only given to a paired device. A paired device can do what the page does on a Wall, but not what only the computer's owner should do: it cannot stop the server, change personal settings (so it cannot change sharing), pair or remove devices, import files, or open or make a Wall at a path of its choosing (it may open Walls listed on the home page and make one by name in the Walls folder).

## Known limits

- Plain HTTP on the home network. The token travels unencrypted on the Wi-Fi, as most home media servers do; someone on the same network who can sniff traffic could copy it. HTTPS would need a certificate the phone trusts, which means installing a local certificate authority: left for later.
- Browsers treat `http://192.168.x.x` as not secure, so the **service worker does not register there** and Chrome on Android adds a home-screen shortcut rather than a full install. iOS Safari's Add to Home Screen still opens it full-screen. On `localhost` and in the desktop app the service worker works. It caches only the app shell (the page, its script, styles, fonts and icons), never `/api/` responses.
- Windows asks once to allow Wallmap (Node or the desktop app) through the firewall on private networks the first time sharing is turned on.
