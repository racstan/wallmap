# Similar apps (researched 2026-12-15)

Sources are the apps' own sites and docs, checked by web search. "Unverified" means no primary page confirmed it.

## Map-pinning tools

| App | Platforms, hosting, price | What it holds | Custom image as the map? | Offline |
|---|---|---|---|---|
| [Padlet](https://padlet.help/l/en/article/no92er3u9d-how-do-i-pin-a-location-on-the-map-format) (Map format) | Web, iOS, Android; cloud. Free tier: 3 boards, about 20 MB uploads | A board holds Posts: title, text, one attachment (photo, link, video, audio), a lat/long pin | No: only built-in map styles | Unverified, probably none |
| [Proxi](https://www.proxi.co/) | Web; cloud. Free tier, Pro from $32/month | Map → pins with categories and custom icons; AI drafts a map from a document | No. "Image-to-Map" pulls pins *out of* an image instead of using it as the map | Unverified |
| [Mapme](https://cdn.mapme.com/features/) | Web; cloud. About $30/month (unverified) | Map → layers or categories → pins with media; CSV import | Partly: overlays images such as floor plans *on top of* a real map | Static exports only |
| [Atlist](https://atlist.com/features) | Web, built on Google Maps; cloud. Free tier, about $20/month | Map → marker groups → markers that open photo popups | No | Unverified |
| [Felt](https://felt.com/pricing) | Web; cloud GIS. Free tier, then $199 to $1,250+/month | Maps, Layers, Elements (drawings), comments; [REST API](https://developers.felt.com/rest-api) | Only geo-referenced rasters (GeoTIFF) | Business tier and up |

All five pin to real latitude and longitude on online map tiles. None lets you take an arbitrary picture, such as an outline of India, and use it as the board.

## Infinite canvas and image boards

| App | Platforms, hosting, price | Model and image handling | File format |
|---|---|---|---|
| [PureRef](https://www.pureref.com/) | Desktop; local; pay what you want | Images and notes on a canvas. Drag, paste, scale, rotate, crop, flip, auto-arrange, always on top | Closed `.pur` ([community spec](https://github.com/FyorDev/PureRef-format)) |
| [BeeRef](https://github.com/rbreu/beeref) | Desktop; local; GPL-3.0, Python/PyQt6 | Like PureRef: move, scale, rotate, crop, flip, text notes, arrange | `.bee` = one SQLite file with images embedded (sqlar table) |
| [refern](https://refern.app/) | Desktop; local-first; $35 once, optional paid cloud | An indexed library (folders in place, tags, notes, auto-tagger) plus canvas boards; keeps tags for missing files; imports from PureRef and Eagle | Unverified |
| [Milanote](https://milanote.com/) | Web, desktop, mobile; cloud. Free tier caps uploads at 10 | Nested boards; cards for notes, images, links, to-dos, columns, arrows | Closed cloud |
| [Obsidian Canvas](https://obsidian.md/help/plugins/canvas) | Desktop, mobile; local files | Cards (files, images, notes, web pages), groups, labelled coloured arrows | Open [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) |

### JSON Canvas 1.0, the only open format

- A file has a `nodes` array and an `edges` array. Order in `nodes` is the z-order: the first node is at the bottom and the last is on top.
- Every node has `id`, `type`, `x`, `y`, `width`, `height` (integers) and an optional `color`, either a hex value or a preset from `"1"` to `"6"`.
- There are four node types: `text`, `file` (a path), `link` (a URL) and `group`. A group has a `label`, and its `background` image can be drawn as `cover`, `ratio` or `repeat`.
- An edge has `fromNode`, `toNode`, optional sides, arrow ends, a `color` and a `label`.
- There is no field for crop, rotation or a geographic position. Which nodes are in a group follows from where they sit, not from a child list.
- LocalOffice already uses this format for its canvases.

## Patterns they share

- A board holds items with x, y, width, height, z-order, and sometimes rotation, crop and colour.
- Images are either linked by path (Obsidian, refern) or embedded in the file (BeeRef, sometimes PureRef).
- Groups are frames you draw. Membership comes from position, not from a parent link.
- Arrows are directed and can carry a label and a colour.
- Local-first tools keep each board in one file, SQLite or JSON.

## Gaps Wallmap could fill

1. **Any picture as the board.** A world outline, a map of India or a floor plan can be the background, and Images are placed on top of it. No map tool does this, and the canvas tools only offer a plain colour, apart from JSON Canvas group backgrounds.
2. **Placeholders that belong.** A "no picture yet" Image that holds its place, size and links. None of the tools treat this as a normal item.
3. **Every surface on one open file.** MCP, CLI, web, desktop and mobile all read the same file. Felt is the only one with an API, and only on expensive tiers. Obsidian has the only open format but no CLI or MCP.
4. **No online map service.** Map outlines come with the app, so there's no tile server, API key or Google dependency.
5. **Scripted layout.** Arrange or cluster Images by region, and crop faces to matching portraits. PureRef and BeeRef only arrange by hand or with simple tools.
6. **No caps.** Free local use with no limits on items or uploads.
