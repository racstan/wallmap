# Settings

Two kinds only: **Personal** (the user) and **per Board**. Both are described once, in `src/settings/spec.ts` (label, one-line hint, type, default, group). The Settings sheet, the CLI and the tests all read that table, so no setting exists in one place only. This is Lineage's design (`C:\Programming\Lineage\docs\architecture\settings.md`).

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
| `zoomOnOpen` | fit, last | the camera when a Board opens: whole Board, or the last view (kept in `localStorage` per Board file) |
| `boardsFolder` | text | where New Board saves and Open looks; empty means Documents\Wallmap (`WALLMAP_BOARDS` moves that default). `boardsFolder()` in `src/recent.ts` reads it. |

An AI cannot change them: the MCP `settings` tool and the `board_settings` op refuse personal keys.

The server compares the file's modified time on every poll (250 ms), so a change made by the CLI reaches open pages as a `settings` server-sent event; the page re-reads `/api/settings` and applies it.

## Per-Board settings

Stored in the Board file as `meta` rows (`name`, and `s_<key>` holding JSON for the rest), written through `Board.setSettings()` / `resetSettings()`: one Change each ("Changed Board settings: drawLinks"), so they appear in History and Undo takes them back.

| Key | Values | Effect |
|---|---|---|
| `name` | text | what the Board is called (Undo restores it); never empty |
| `description` | text | a few words on what it is for |
| `placeholderPalette` | auto, or one colour (name or #rrggbb) | the tile colour of Placeholder Images with no colour of their own |
| `drawLinks` | on/off | hides the Link arrows on screen; nothing is deleted |

`reset` removes the `s_` rows; the name stays. `Scene.settings` carries them to the page.

## Surfaces

- Sheet (`settings.ts`): the gear, or `,`. Tabs **You** and **This Board**, rows with a label and hint, segmented controls and switches, saved at once, "Reset to defaults" per tab.
- HTTP: `GET /api/settings` (both kinds with their specs), `POST /api/settings/personal` and `POST /api/settings/board` (`{ patch }` or `{ reset: true }`, guarded like every write).
- CLI: `wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-board]`. A key found only in one table needs no flag; `reset` needs one.
- MCP: the `settings` tool (get, set, reset) and the `board_settings` / `board_settings_reset` ops: this Board only.
