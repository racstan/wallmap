# CLI

`src/cli.ts` calls `runCli` (`src/commands.ts`), which takes argv and an `Io` (out, err, env) and returns an exit code, so tests run it in-process. `wallmap --help` lists every command.

- Commands that need a Board open the one named by `--board`, else the last used (`src/recent.ts`), as actor `cli`, and close it after.
- `new`, `boards`, `open`, `serve`, `mcp` need no open Board. `open`/`serve` live in `src/server/commands.ts`; `mcp` in `src/mcp/run.ts`.
- `export-canvas` / `import-canvas` are in `src/canvas.ts` (JSON Canvas 1.0): Images become `file` nodes (pictures in `<name>-pictures/` beside the file) or `text` nodes; Links become edges; Stacks become groups; on import a group becomes a Stack of the Images whose centre is inside it. The one non-standard field is a `caption` on file nodes.
- Errors (`BoardError`, `PictureError`, bad usage) print a plain sentence and return 1 (2 for usage).

- `wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-board]`: personal settings (`settings.json` in the home folder) and this Board's (undoable Changes). See [settings](settings.md).
