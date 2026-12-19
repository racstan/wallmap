# Release

Publishing a GitHub release (tag `vX.Y.Z`), or running Release by hand with a tag, runs `.github/workflows/release.yml`:

1. **npm** `wallmap` through npm trusted publishing (no token); `prepublishOnly` typechecks, tests and builds.
2. **PyPI** `wallmap` through PyPI trusted publishing: `npm run build:python` puts the built Wallmap in `python/src/wallmap/app`, and the launcher runs it with Node from `nodejs-wheel-binaries`. First release: add a pending publisher on pypi.org (project wallmap, owner racstan, repository wallmap, workflow release.yml).
3. **Docker** `ghcr.io/racstan/wallmap` and `rachitasthana/wallmap` (Docker Hub needs the `DOCKERHUB_TOKEN` secret, else skipped). The image installs that version from npm. `WALLMAP_HOST=0.0.0.0` lets `serve` be reached through a port published on 127.0.0.1; the Host check still allows only localhost names.
4. **MCP Registry** `io.github.racstan/wallmap` from `server.json`, after the three above exist. Ownership is proved by `mcpName` in package.json, the `mcp-name` line in `python/README.md` and the image's `io.modelcontextprotocol.server.name` label.

Before tagging, the version must agree in `package.json`, `src/version.ts` and `server.json` (four places in it); the registry job stops if not. `test.yml` and `desktop.yml` run on the tag push.
