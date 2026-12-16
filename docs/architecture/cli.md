# CLI

`src/cli.ts` calls `runCli` (`src/commands.ts`), which takes argv and an `Io` (out, err, env) and returns an exit code, so tests run it in-process. `wallmap --help` lists every command.

- Commands that need a Wall open the one named by `--wall`, else the last used (`src/recent.ts`), as actor `cli`, and close it after.
- `new`, `walls`, `open`, `serve`, `mcp` need no open Wall. `open`/`serve` live in `src/server/commands.ts`; `mcp` in `src/mcp/run.ts`.
- `export-canvas` / `import-canvas` are in `src/canvas.ts` (JSON Canvas 1.0): Images become `file` nodes (pictures in `<name>-pictures/` beside the file) or `text` nodes; Links become edges; Stacks become groups; on import a group becomes a Stack of the Images whose centre is inside it. Two non-standard properties (other apps ignore them): `caption` on file nodes, and `description` on any node (read back on import). Video pictures are written as `.mp4` / `.webm` files.
- `add ... --description <d>` sets the Description of a new Image; `edit <image> [--caption <c>] [--description <d>]` changes the Caption and/or Description as one Change (`""` clears the Description; `caption <image> <text>` still sets only the Caption). `show <image>` prints the Description. `--file` and `--url` take MP4 and WebM videos as well as pictures.
- Errors (`WallError`, `PictureError`, bad usage) print a plain sentence and return 1 (2 for usage).

- `wallmap arrange <grid|rectangle|row|column|circle|triangle> [image]... [--gap n]`: lay the Images (or the whole Wall) out in a pattern as one undoable Change (default gap 40).
- `wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-wall]`: personal settings (`settings.json` in the home folder) and this Wall's (undoable Changes). See [settings](settings.md).
