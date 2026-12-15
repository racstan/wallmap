# Store

One SQLite file per Board (ADR 0002), opened with the built-in `node:sqlite` (`src/store/sqlite.ts` hides its experimental warning).

- `src/store/schema.ts`: tables `meta`, `pictures`, `images`, `links`, `stacks`, `changes`. Format number in `PRAGMA user_version`.
- `src/store/boardFile.ts`: `BoardFile.create/open`, and `change(actor, summary, fn)`. All writes happen in `fn` through a `Writer` (`insert/update/delete` on `meta`, `images`, `links`, `stacks`); each is recorded as a row image, so one transaction is one Change. `batch()` joins many calls into one Change. Actors: `dashboard`, `cli`, `mcp`.
- `src/board.ts`: `Board`, the API everything uses (add, caption, move, resize, order, setPicture, remove, link, stacks, fan/gather, history). It resolves Images by id or Caption.
- `src/history.ts`: undo reverses the newest live Change; redo re-applies the oldest undone one. A new Change marks undone ones `dead` (no redo). The Board's creation cannot be undone.
- Pictures live in `pictures`, once per content hash (sha-256). They are not tracked by Changes (an Image only names a picture id), so undoing an add leaves the bytes behind; there is no clean-up yet.
- Placeholder Image = `picture_id` NULL. Colour NULL = automatic from the Caption (`src/model/colour.ts`).
- A Stack's `top_id` is the Image shown while gathered; gathering moves members onto the top Image's place, fanning lays them in a row from it. Moving any member moves the whole Stack.
- `src/images/info.ts` reads PNG, JPEG, GIF and WebP sizes from headers; `src/images/source.ts` loads pictures from a file, bytes or an http(s) URL (25 MB limit, image types only).
- `src/recent.ts`: recent Boards in `~/.wallmap/recent.json` (`WALLMAP_HOME`), default folder `Documents\Wallmap` (`WALLMAP_BOARDS`).
