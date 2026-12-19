# wallmap

<!-- mcp-name: io.github.racstan/wallmap -->

A local-first wall of Images: one infinite canvas per file, with a CLI, an MCP server and a browser dashboard.

This is the Python package of [wallmap](https://github.com/racstan/wallmap): the same program as on npm, under the same name, run with a bundled Node.js, so you do not need Node installed.

```sh
uvx wallmap open            # the dashboard, in your browser
pipx install wallmap        # or install it once
wallmap new philosophers
```

Add it to your MCP client as a stdio server:

```json
{ "mcpServers": { "wallmap": { "command": "uvx", "args": ["wallmap", "mcp"] } } }
```

It runs on your computer and uploads nothing. See the [full README](https://github.com/racstan/wallmap#readme) for the commands, the dashboard and the MCP tools.

Licensed under PolyForm Noncommercial 1.0.0.
