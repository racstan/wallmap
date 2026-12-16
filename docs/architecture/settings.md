# Settings

Two kinds only: **Personal** (the user) and **per Wall**. Both are described once, in `src/settings/spec.ts` (label, one-line hint, type, default, group). The Settings sheet, the CLI and the tests all read that table, so no setting exists in one place only. This is Lineage's design (`C:\Programming\Lineage\docs\architecture\settings.md`).

## Personal settings

Stored per user in `settings.json` in the Wallmap home folder (`~/.wallmap`; `WALLMAP_HOME` moves it), next to `recent.json`. Only what differs from the defaults is written; a damaged file means defaults. Code: `src/settings/personal.ts`.

| Key | Values | Where it takes effect |
|---|---|---|
| `theme` | auto, light, dark | the page (`applyTheme`, `theme.ts`) |
| `colourBlindPalette` | on/off | DESIGN.md's colour-blind-safe roles (Link colour, warning, danger, live dot) and a safe set of Placeholder Image tiles |
| `animation` | system, full, reduced, off | reduced: the camera jumps instead of gliding; off: also no CSS transitions |
| `showCaptions` | always, hover, never | Captions under picture Images (`draw.ts`); a Placeholder Image always shows its Caption |
| `showLinkLabels` | on/off | the pill on a Link |
| `newImageSize` | small, medium, large | the size of a Placeholder Image added in the page (160x96, 200x120, 280x168) |
| `movingImages` | loop, once, paused | animated GIF and WebP and videos (always muted): loop forever, play once and stay on the last frame, or show the first frame. Independent of `animation`. The panel's Play/Pause overrides it for one picture until the page reloads (`moving.ts`) |
| `zoomOnOpen` | fit, last | the camera when a Wall opens: whole Wall, or the last view (kept in `localStorage` per Wall file) |
| `wallsFolder` | text | where New Wall saves and Open looks; empty means Documents\Wallmap (`WALLMAP_WALLS` moves that default). `wallsFolder()` in `src/recent.ts` reads it. |

An AI cannot change them: the MCP `settings` tool and the `wall_settings` op refuse personal keys.

The server compares the file's modified time on every poll (250 ms), so a change made by the CLI reaches open pages as a `settings` server-sent event; the page re-reads `/api/settings` and applies it.

## Per-Wall settings

Stored in the Wall file as `meta` rows (`name`, and `s_<key>` holding JSON for the rest), written through `Wall.setSettings()` / `resetSettings()`: one Change each ("Changed Wall settings: drawLinks"), so they appear in History and Undo takes them back.

| Key | Values | Effect |
|---|---|---|
| `name` | text | what the Wall is called (Undo restores it); never empty |
| `description` | text | a few words on what it is for |
| `placeholderPalette` | auto, or one colour (name or #rrggbb) | the tile colour of Placeholder Images with no colour of their own |
| `drawLinks` | on/off | hides the Link arrows on screen; nothing is deleted |

`reset` removes the `s_` rows; the name stays. `Scene.settings` carries them to the page.

## Surfaces

- Sheet (`settings.ts`): the gear, or `,`. Tabs **You** and **This Wall**, rows with a label and hint, segmented controls and switches, saved at once, "Reset to defaults" per tab.
- HTTP: `GET /api/settings` (both kinds with their specs), `POST /api/settings/personal` and `POST /api/settings/wall` (`{ patch }` or `{ reset: true }`, guarded like every write).
- CLI: `wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-wall]`. A key found only in one table needs no flag; `reset` needs one.
- MCP: the `settings` tool (get, set, reset) and the `wall_settings` / `wall_settings_reset` ops: this Wall only.

- `shareOnNetwork` (personal, group Phone, default off): "Share on the home network". Shown on the Settings sheet's **Phone** tab (not "You"). Opens the server's network listener for paired phones (see [server](server.md)). Like every personal setting, MCP refuses it, so an AI cannot open Wallmap to the network.
