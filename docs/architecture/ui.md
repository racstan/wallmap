# UI

`src/ui/` is bundled by esbuild into `dist/ui` (`scripts/build-cli.mjs`), fonts copied from `@fontsource` so it works offline. It follows DESIGN.md: Lineage's look (ivory and ink, Cormorant Garamond for Captions, Figtree for controls), light or dark from the system.

- `main.ts`: state (Scene, selection, camera), pointer and keyboard handling, toolbar, adding and dropping, live updates. Every edit is posted as ops to `/api/ops`; the page then re-reads `/api/board`.
- `draw.ts`: Canvas 2D drawing with level of detail (tiny Images are flat tiles; pictures and Captions appear when large enough; only what is on screen is drawn). Pictures are cached as bitmaps of at most 640 px.
- `geometry.ts`: pure hit-testing, resize and Link geometry. `camera.ts`: pan and zoom maths. `theme.ts`: palettes. `home.ts`: the Boards page. `api.ts`: fetch with the session token.
- Placeholder Images draw their Caption on a tile (automatic colour from the Caption, or the user's choice); picture Images fill the card and show the Caption below. A gathered Stack shows only its top Image with a pile edge; a fanned one shows a dashed frame.
- Backdrops are planned, not drawn yet.
