# Wallmap

A local-first wall of Images. A **Wall** is an infinite canvas kept as one SQLite `.wallmap` file on your computer. Put pictures on it (or just a Caption, which becomes a **Placeholder Image** you can give a picture later), draw **Links** between them, and pile them into **Stacks**. Use it from the browser, the terminal, or an AI. Every edit is a recorded **Change** that can be undone.

Backdrops (one large picture under everything, such as a world outline) are planned, not in v0.1.

## Install

Needs Node 22.13 or newer.

```
npm install -g wallmap
```

Or, with no Node installed (the Python package brings its own Node.js):

```
pipx install wallmap         # or run it once: uvx wallmap open
```

Or in Docker, for the CLI and the MCP server (the image is `rachitasthana/wallmap`, also `ghcr.io/racstan/wallmap`):

```
docker run --rm -v "$PWD:/data" rachitasthana/wallmap new philosophers   # makes ./philosophers.wallmap
docker run -i --rm -v "$PWD:/data" rachitasthana/wallmap mcp             # the MCP server on stdio
```

Your Walls are the files in the folder you mount on `/data`. On Linux add `--user "$(id -u):$(id -g)"` so the files belong to you. For the browser dashboard, publish its port on this computer only: `docker run --rm -p 127.0.0.1:27896:27896 -v "$PWD:/data" rachitasthana/wallmap serve`, then open http://localhost:27896.

From a clone: `npm install && npm run build`, then `node dist/cli.js ...`.

## From the browser

```
wallmap new philosophers     # makes Documents\Wallmap\philosophers.wallmap
wallmap open                 # starts the dashboard in the background and opens your browser
```

The dashboard runs at `http://127.0.0.1:27896` (this port is reserved for Wallmap; if it is taken, `wallmap open --port <n>`). `wallmap open --stop` stops it.

- Drag empty space (or hold Space and drag) to pan; wheel or pinch to zoom; **Fit to screen** (or F).
- Click, Shift-click or Shift-drag to select; drag to move; drag a corner to resize (Shift for free shape).
- Double-click an Image to edit its Caption; double-click empty space, or type in the bar at the bottom, to add a Placeholder Image.
- Drop or paste pictures, or paste a picture address (it is downloaded once and kept in the file).
- Drag from the dot on an Image's edge to another Image to draw a Link; double-click a Link to label it.
- Select several Images and **Make Stack**; fan it out or gather it again.
- Ctrl+Z undoes, Ctrl+Shift+Z redoes. The page follows your system's light or dark theme and updates live when the CLI or an AI changes the Wall.

## From the terminal

```
wallmap add --text "Kant"
wallmap add --file kant.png --caption "Kant" --at 300,0 --size 200
wallmap add --url https://example.org/hume.jpg --caption "Hume"
wallmap link Kant Hume --label "read" --color blue
wallmap stack create Moderns Kant Hume
wallmap picture Kant --file kant.png       # a Placeholder Image gets its picture; place, size, Stack and Links stay
wallmap undo
wallmap export-canvas philosophers.canvas  # JSON Canvas 1.0, pictures in a folder beside it
wallmap --help
```

Commands act on the last Wall used, or on `--wall <file>`. Images are named by id or Caption.

## From an AI

```
claude mcp add wallmap -- wallmap mcp
```

Wallmap is also in the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.racstan/wallmap`.

The AI gets a few grouped tools (walls, images, links, stacks, batch, history). Every write is a Change by `mcp`, and an open dashboard shows it live. See [docs/architecture/mcp.md](docs/architecture/mcp.md).

## More

[GLOSSARY.md](GLOSSARY.md) names the terms; [docs/adr/](docs/adr/) records the decisions; [docs/architecture/](docs/architecture/) explains each part.

## Licence

Free for personal, noncommercial use under PolyForm Noncommercial 1.0.0 (see [LICENSE.md](LICENSE.md)). Use by or for a business needs a commercial licence, priced by company size: see [Wallmap pricing](https://wallmap.racstan.dev/#pricing).
