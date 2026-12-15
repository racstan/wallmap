# Wallmap

A local-first board of Images: one TypeScript package giving the `wallmap` CLI, an MCP server (`wallmap mcp`) and a local web dashboard (`wallmap open`). Single user; each Board is one SQLite `.wallmap` file.

## Rules

- Use the words in [GLOSSARY.md](GLOSSARY.md) (Board, Backdrop, Image, Placeholder Image, Caption, Link, Stack, Change) in code, messages and docs.
- Everything on a Board is an Image; text with no picture is a Placeholder Image, never a separate note type.
- Backdrops (ADR 0001) are planned, not in v0.1: for now a Board is just an infinite canvas.
- Every write goes through the Board's change function so it is recorded and undoable; never write tables directly.
- No AI features inside the app (ADR 0003).
- UI look comes from [DESIGN.md](DESIGN.md).
- Node 22.13+; SQLite is the built-in `node:sqlite`. Runtime dependencies: only `@modelcontextprotocol/sdk` and `zod`.
- Desktop and mobile apps are not built yet; do not add them.

## Where things are

- Decisions: [docs/adr/](docs/adr/). Research on similar apps: [docs/research/similar-apps.md](docs/research/similar-apps.md).
