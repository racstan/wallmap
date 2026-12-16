# MCP

`wallmap mcp` serves MCP over stdio (`src/mcp/server.ts`). Each call opens the Wall file, works, and closes it, so an open dashboard (another process) sees every write live. Every write is a Change by `mcp`.

A connection must open or create a Wall before writing (`walls`); until then reads use the last-used Wall and say so.

## Tools

- `walls`: `list`, `open` (path), `create` (path, name), `current`, `rename`.
- `images`: `list`, `show` (image), `add` (caption, description, file or url for a picture or an MP4/WebM video, x, y, width, height, color), `caption`, `description` (image, description; empty clears it), `color`, `move` (x,y or dx,dy), `arrange` (pattern grid/rectangle/row/column/circle/triangle, optional gap; no images = the whole Wall; one Change), `resize`, `place` (x,y,width,height), `order` (position front or back), `picture` (give an Image a picture), `remove`.
- `links`: `list`, `add` (from, to, label, color), `update` (label, color), `remove` (from, to).
- `stacks`: `list`, `create` (name, images), `add`, `remove`, `fan`, `gather`, `top`, `rename`, `delete`.
- `batch`: `records` (a list of ops) run as ONE Change: all or nothing, one undo. `as` names a new Image or Stack; `@name` uses it later in the batch. Ops: `add_image caption description color move arrange resize place order picture remove link update_link unlink stack_create stack_add stack_remove stack_fan stack_gather stack_delete stack_top stack_rename rename_wall`.
- `history`: `list`, `undo`, `redo`.

The single-write tools and `batch` share one op engine (`src/ops.ts`), which the dashboard's server also uses. Pictures from `file` or `url` are loaded first, then the writes run together. URLs: http and https only, image types only, 25 MB.

- `settings` (get, set, reset) and the batch ops `wall_settings` / `wall_settings_reset`: this Wall's `name`, `description`, `placeholderPalette`, `drawLinks`. Personal settings are refused: an AI cannot change how the user's Wallmap looks or behaves. See [settings](settings.md).
