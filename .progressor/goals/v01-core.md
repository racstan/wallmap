# Wallmap v0.1: CLI, MCP and dashboard

## Tasks

- [x] Package scaffold ^t1
  - summary: TypeScript package set up like Lineage: build, test, bin `wallmap`.
  - code: `package.json`
  - code: `tsconfig.json`
  - code: `scripts/build-cli.mjs`
  - helper: Sonnet
  - helper branch: worktree branch (helper)
  - helper folder: worktree of C:\Programming\wallmap
  - commits: 856a1e5 94e2c72
  - branch: main
  - estimate: 30m
  - time spent: 20m
  - started: 2026-12-15T14:35:09.216Z
  - finished: 2026-12-15T14:55:36.926Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.143Z by AI
- [x] Board store with Changes and undo ^t2
  - summary: One SQLite .wallmap file per Board holding Images, picture bytes, Backdrop, Links, Stacks and recorded, undoable Changes.
  - code: `src/store`
  - code: `src/model`
  - code: `src/board.ts`
  - code: `src/history.ts`
  - branch: main
  - estimate: 3h
  - finished: 2026-12-15T14:55:36.927Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.265Z by AI
- [x] CLI commands ^t3
  - summary: new, add (file/URL/text placeholder), move, resize, link, stack, backdrop, show, undo, export/import JSON Canvas.
  - code: `src/cli.ts`
  - code: `src/commands.ts`
  - branch: main
  - estimate: 2h
  - finished: 2026-12-15T14:55:36.927Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.386Z by AI
- [x] MCP server ^t4
  - summary: `wallmap mcp` over stdio with grouped tools; every write is a Change by mcp.
  - code: `src/mcp`
  - branch: main
  - estimate: 2h
  - finished: 2026-12-15T14:55:36.928Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.504Z by AI
- [x] Web dashboard ^t5
  - summary: `wallmap open`: home page of Boards and a canvas view with pan/zoom, drag, resize, z-order, Links, Stacks, Backdrop, drop/paste/URL, live updates, Lineage look.
  - code: `src/server`
  - code: `src/ui`
  - branch: main
  - estimate: 6h
  - finished: 2026-12-15T14:55:36.928Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.623Z by AI
- [x] Docs and README ^t6
  - summary: README with install and use; one architecture file per area.
  - code: `README.md`
  - code: `docs/architecture`
  - branch: main
  - estimate: 45m
  - finished: 2026-12-15T14:55:36.928Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.751Z by AI
- [x] Review, test and merge ^t7
  - summary: Read the helper's diff, run tests, try the dashboard in the browser, merge.
  - branch: main
  - tests: 36 passed, typecheck and build clean
  - estimate: 1h
  - finished: 2026-12-15T14:55:36.928Z
  - added: 2026-12-15T14:34:21.715Z by AI
  - updated: 2026-12-15T14:55:37.809Z by AI

## Decisions

- v0.1 is only an infinite canvas: Backdrops (map pictures such as world or India outlines) come in a later Goal. ^c1
  - added: 2026-12-15T14:35:54.882Z by AI

## Hand tests

- [ ] Drop and paste pictures onto the Board, resize with the corner handles, and fan and gather a Stack in the dashboard (the helper didn't test these in the browser). ^h1
  - added: 2026-12-15T14:55:37.849Z by AI
