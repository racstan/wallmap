# Wallmap

A local-first wall of Images: one TypeScript package giving the `wallmap` CLI, an MCP server (`wallmap mcp`) and a local web dashboard (`wallmap open`). Single user; each Wall is one SQLite `.wallmap` file.

## Rules

- Use the words in [GLOSSARY.md](GLOSSARY.md) (Wall, Backdrop, Image, Placeholder Image, Caption, Link, Stack, Change) in code, messages and docs.
- Everything on a Wall is an Image; text with no picture is a Placeholder Image, never a separate note type.
- Backdrops (ADR 0001) are planned, not in v0.1: for now a Wall is just an infinite canvas.
- Every write goes through the Wall's change function so it is recorded and undoable; never write tables directly.
- No AI features inside the app (ADR 0003).
- UI look comes from [DESIGN.md](DESIGN.md).
- Node 22.13+; SQLite is the built-in `node:sqlite`. Runtime dependencies: only `@modelcontextprotocol/sdk` and `zod`.
- The desktop app is Electron in `apps/desktop/` around the same server and page (ADR 0004); the phone is a companion (ADR 0005): the same page over home Wi-Fi after pairing, nothing stored on the phone.

## Where things are

- How each part works: [store](docs/architecture/store.md), [cli](docs/architecture/cli.md), [mcp](docs/architecture/mcp.md) (tool list), [server](docs/architecture/server.md) (dashboard on 127.0.0.1:27896), [ui](docs/architecture/ui.md), [settings](docs/architecture/settings.md) (personal and per-Wall, one spec table), [desktop](docs/architecture/desktop.md) (Electron app, installers), [mobile](docs/architecture/mobile.md) (phone companion: sharing on the home network, port 28912, pairing). Publishing (npm, Docker, PyPI, MCP Registry): [release](docs/architecture/release.md).
- Decisions: [docs/adr/](docs/adr/). Research on similar apps: [docs/research/similar-apps.md](docs/research/similar-apps.md).

## Commands

- `npm test`: vitest (quiet: `npx vitest run --reporter=dot`).
- CI: GitHub Actions (`.github/workflows/test.yml`), Ubuntu and Windows, only on a `v*` release tag or by hand; not on every commit. Run tests locally while working.
- `npm run typecheck`: `tsc --noEmit` for the code and tests, and for `src/ui`.
- `npm run build`: `tsc` to `dist/`, then esbuild bundles `dist/cli.js` and the page in `dist/ui/`.
