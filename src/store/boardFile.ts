// A Board's .wallmap file: one SQLite database (ADR 0002). Every write goes through change(), which
// runs it in one transaction and records a Change with the row images needed to undo and redo it.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync as DatabaseSyncType, SQLInputValue, StatementSync as StatementSyncType } from "node:sqlite";
import { sqlite } from "./sqlite.js";
import { FORMAT_VERSION, SCHEMA, TRACKED_TABLES, type TrackedTable } from "./schema.js";

/** Who made a Change. */
export type Actor = "dashboard" | "cli" | "mcp";
export const ACTORS: readonly Actor[] = ["dashboard", "cli", "mcp"];

export type Value = string | number | null;
export type Row = { id: number } & Record<string, Value>;

/** One row written by a Change: before is null for an insert, after is null for a delete. */
export interface RowOp {
  table: TrackedTable;
  id: number;
  before: Row | null;
  after: Row | null;
}

export class BoardFileError extends Error {}

const TABLES = new Set<string>(TRACKED_TABLES);

export class BoardFile {
  readonly path: string;
  readonly db: DatabaseSyncType;
  private ops: RowOp[] | null = null;
  private joined = false;
  private readonly statements = new Map<string, StatementSyncType>();

  private constructor(path: string, db: DatabaseSyncType) {
    this.path = path;
    this.db = db;
    // another process (the dashboard's server, the CLI) may hold the file for a moment: wait, don't fail
    db.exec("PRAGMA busy_timeout = 3000");
  }

  prepare(sql: string): StatementSyncType {
    let statement = this.statements.get(sql);
    if (!statement) this.statements.set(sql, (statement = this.db.prepare(sql)));
    return statement;
  }

  /** Makes a new Board file; refuses to overwrite an existing file. */
  static create(path: string, name: string, actor: Actor): BoardFile {
    const full = resolve(path);
    if (existsSync(full)) throw new BoardFileError(`${full} already exists. Open it, or pick another file name.`);
    const file = new BoardFile(full, new (sqlite().DatabaseSync)(full));
    file.db.exec(SCHEMA);
    file.db.exec(`PRAGMA user_version = ${FORMAT_VERSION}`);
    file.change(actor, `Created Board "${name}"`, (w) => {
      w.insert("meta", { key: "name", value: name });
      w.insert("meta", { key: "format", value: String(FORMAT_VERSION) });
    });
    return file;
  }

  static open(path: string): BoardFile {
    const full = resolve(path);
    if (!existsSync(full)) throw new BoardFileError(`No Board at ${full}. Make one with: wallmap new ${path}`);
    let db: DatabaseSyncType;
    try {
      db = new (sqlite().DatabaseSync)(full);
      const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
      if (version > FORMAT_VERSION) {
        db.close();
        throw new BoardFileError(`${full} was made by a newer Wallmap (format ${version}); update Wallmap to open it.`);
      }
      const hasMeta = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta'").get();
      if (!hasMeta) {
        db.close();
        throw new BoardFileError(`${full} is not a Wallmap Board.`);
      }
    } catch (error) {
      if (error instanceof BoardFileError) throw error;
      throw new BoardFileError(`${full} is not a Wallmap Board (${(error as Error).message}).`);
    }
    return new BoardFile(full, db);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  get name(): string {
    return this.meta("name") ?? "Untitled Board";
  }

  meta(key: string): string | undefined {
    return (this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value;
  }

  get<T = Row>(table: TrackedTable, id: number): T | undefined {
    return this.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as T | undefined;
  }

  all<T = Row>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  one<T = Row>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  /** Stores a picture once (by content hash) and returns its id. Not a Change: only Images naming it are. */
  storePicture(bytes: Uint8Array, mime: string, width: number, height: number): number {
    const hash = createHash("sha256").update(bytes).digest("hex");
    const have = this.one<{ id: number }>("SELECT id FROM pictures WHERE hash = ?", hash);
    if (have) return have.id;
    const info = this.prepare("INSERT INTO pictures (hash, mime, width, height, bytes) VALUES (?, ?, ?, ?, ?)").run(hash, mime, width, height, bytes);
    return Number(info.lastInsertRowid);
  }

  /** Runs fn as one Change: all its writes or none, recorded with who made it. A Change that writes nothing is not recorded. */
  change<T>(actor: Actor, summary: string, fn: (w: Writer) => T): T {
    if (this.ops) {
      if (this.joined) return fn(new Writer(this));
      throw new Error("A Change is already running on this Board.");
    }
    this.ops = [];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn(new Writer(this));
      if (this.ops.length > 0) {
        // a new Change makes the undone ones impossible to redo
        this.db.exec("UPDATE changes SET dead = 1 WHERE undone_at IS NOT NULL AND dead = 0");
        this.db
          .prepare("INSERT INTO changes (at, actor, summary, ops) VALUES (?, ?, ?, ?)")
          .run(new Date().toISOString(), actor, summary, JSON.stringify(this.ops));
      }
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    } finally {
      this.ops = null;
    }
  }

  /** Runs fn as ONE Change: every Change its Board calls would make joins it. */
  batch<T>(actor: Actor, summary: string, fn: () => T): T {
    return this.change(actor, summary, () => {
      this.joined = true;
      try {
        return fn();
      } finally {
        this.joined = false;
      }
    });
  }

  /** Writes rows without recording a Change; only the history uses it, to undo and redo. */
  applyUntracked(fn: (w: Writer) => void): RowOp[] {
    const ops: RowOp[] = [];
    this.ops = ops;
    try {
      fn(new Writer(this));
    } finally {
      this.ops = null;
    }
    return ops;
  }

  /** @internal */
  record(op: RowOp): void {
    if (!this.ops) throw new Error("Writes to a Board must happen inside change().");
    this.ops.push(op);
  }
}

/** The writes a Change may make. Each one is recorded so it can be undone. */
export class Writer {
  constructor(private readonly file: BoardFile) {}

  /** Inserts a row; give `id` only to put back a row an undo restores. Returns its id. */
  insert(table: TrackedTable, values: Record<string, Value | undefined>): number {
    check(table);
    const cols = Object.keys(values);
    const sql = `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
    const info = this.file.prepare(sql).run(...cols.map((c) => values[c] ?? null));
    const id = Number(info.lastInsertRowid);
    this.file.record({ table, id, before: null, after: this.file.get(table, id)! });
    return id;
  }

  update(table: TrackedTable, id: number, values: Record<string, Value | undefined>): void {
    check(table);
    const before = this.file.get(table, id);
    if (!before) throw new Error(`No row ${id} in ${table}.`);
    const cols = Object.keys(values).filter((c) => c !== "id" && values[c] !== before[c]);
    if (cols.length === 0) return;
    this.file.db.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((c) => values[c] ?? null), id);
    this.file.record({ table, id, before, after: this.file.get(table, id)! });
  }

  delete(table: TrackedTable, id: number): void {
    check(table);
    const before = this.file.get(table, id);
    if (!before) return;
    this.file.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    this.file.record({ table, id, before, after: null });
  }
}

function check(table: string): void {
  if (!TABLES.has(table)) throw new Error(`${table} is not a table Changes write to.`);
}
