# Server

`wallmap open` / `wallmap serve` (`src/server/commands.ts`, `src/server/server.ts`): a local HTTP server on **127.0.0.1:27896** (reserved for Wallmap; `--port` changes it). `open` pings that port; if a Wallmap server answers it reuses it (switching it to the named Board), if another program holds the port it says so, otherwise it starts `wallmap serve` detached (log in `~/.wallmap/server.log`) and opens the browser (`--no-browser` skips that). A server from an older build is replaced.

- Serves the built page from `dist/ui`. Answers only to Host `localhost`, `127.0.0.1`, `[::1]`.
- Reads: `GET /api/ping`, `/api/session` (token), `/api/home` (recent Boards and the default folder), `/api/board` (the Scene: Images, Links, Stacks, `changeId`), `/api/picture/:id`, `/api/history`, `/api/events` (server-sent events: `hello`, `change`).
- Writes (POST, need the `x-wallmap-token` header and this server's own `Origin`): `/api/ops` (a list of ops from `src/ops.ts`, one Change by `dashboard`), `/api/upload` (raw picture bytes; `caption`, `x`, `y` in the query), `/api/undo`, `/api/redo`, `/api/home/new`, `/api/home/open`, `/api/home/close`, `/api/stop`.
- Live updates: the server polls SQLite's `PRAGMA data_version` (250 ms) and sends `change` when another process (CLI, MCP) wrote; its own writes announce at once. One server shows one Board at a time, or none (home mode).
