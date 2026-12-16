// The tables of a .wallmap file. Every table a Change can touch has an integer `id`; the changes
// table keeps row images so any Change can be undone and redone (src/history.ts).
// Pictures are not tracked: they are stored once by content hash, and a Change only names them.

// Format 2 added images.description and pictures.animated (see migrate() in wallFile.ts).
export const FORMAT_VERSION = 2;

/** The tables Changes write to. */
export const TRACKED_TABLES = ["meta", "images", "links", "stacks"] as const;
export type TrackedTable = (typeof TRACKED_TABLES)[number];

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL
);

-- A picture's bytes, kept once however many Images use it.
CREATE TABLE IF NOT EXISTS pictures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hash TEXT NOT NULL UNIQUE,   -- sha-256 of the bytes
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  animated INTEGER NOT NULL DEFAULT 0,   -- 1 for a GIF or WebP with more than one frame
  bytes BLOB NOT NULL
);

-- An Image; picture_id NULL means a Placeholder Image (its Caption is drawn on a coloured tile).
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  caption TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',   -- the longer text; the Caption is the short title
  x REAL NOT NULL,
  y REAL NOT NULL,
  w REAL NOT NULL,
  h REAL NOT NULL,
  z INTEGER NOT NULL DEFAULT 0,
  color TEXT,                  -- #rrggbb chosen by the user, or NULL for the automatic colour
  stack_id INTEGER,
  picture_id INTEGER
);

-- A Link: a directed arrow between two Images.
CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  color TEXT
);

-- A Stack: a named pile of Images; top_id is the Image shown on top while it is gathered.
CREATE TABLE IF NOT EXISTS stacks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  top_id INTEGER,
  fanned INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  ops TEXT NOT NULL,
  undone_at TEXT,
  undone_by TEXT,
  dead INTEGER NOT NULL DEFAULT 0   -- an undone Change that a newer Change has made impossible to redo
);
`;
