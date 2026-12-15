// Every Change can be undone and redone. Undo marks the newest live Change undone; redo puts the
// oldest undone one back. A new Change makes the undone ones unredoable (dead).
import type { Actor, BoardFile, RowOp, Writer } from "./store/boardFile.js";

export interface ChangeInfo {
  id: number;
  at: string;
  actor: Actor;
  summary: string;
  undoneAt: string | null;
  undoneBy: Actor | null;
}

export class HistoryError extends Error {}

interface ChangeRow {
  id: number;
  at: string;
  actor: Actor;
  summary: string;
  ops: string;
  undone_at: string | null;
  undone_by: Actor | null;
  dead: number;
}

const toInfo = (r: ChangeRow): ChangeInfo => ({ id: r.id, at: r.at, actor: r.actor, summary: r.summary, undoneAt: r.undone_at, undoneBy: r.undone_by });

/** Changes, newest first. */
export function listChanges(file: BoardFile, limit = 20): ChangeInfo[] {
  return file.all<ChangeRow>("SELECT * FROM changes ORDER BY id DESC LIMIT ?", limit).map(toInfo);
}

function reverse(w: Writer, ops: RowOp[]): void {
  for (const op of [...ops].reverse()) {
    if (op.before === null) w.delete(op.table, op.id);
    else if (op.after === null) w.insert(op.table, op.before);
    else w.update(op.table, op.id, op.before);
  }
}

function forward(w: Writer, ops: RowOp[]): void {
  for (const op of ops) {
    if (op.after === null) w.delete(op.table, op.id);
    else if (op.before === null) w.insert(op.table, op.after);
    else w.update(op.table, op.id, op.after);
  }
}

function run(file: BoardFile, fn: () => void): void {
  file.db.exec("BEGIN IMMEDIATE");
  try {
    fn();
    file.db.exec("COMMIT");
  } catch (error) {
    file.db.exec("ROLLBACK");
    throw error;
  }
}

export function canUndo(file: BoardFile): boolean {
  const first = file.one<{ id: number }>("SELECT MIN(id) AS id FROM changes")?.id;
  const row = file.one<{ id: number }>("SELECT id FROM changes WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1");
  return !!row && row.id !== first;
}

export function canRedo(file: BoardFile): boolean {
  return !!file.one("SELECT 1 FROM changes WHERE undone_at IS NOT NULL AND dead = 0 LIMIT 1");
}

/** Undoes the newest Change not yet undone. The Board's creation cannot be undone. */
export function undo(file: BoardFile, actor: Actor): ChangeInfo {
  if (!canUndo(file)) throw new HistoryError("Nothing to undo.");
  const row = file.one<ChangeRow>("SELECT * FROM changes WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1")!;
  const at = new Date().toISOString();
  run(file, () => {
    file.applyUntracked((w) => reverse(w, JSON.parse(row.ops) as RowOp[]));
    file.db.prepare("UPDATE changes SET undone_at = ?, undone_by = ? WHERE id = ?").run(at, actor, row.id);
  });
  return { ...toInfo(row), undoneAt: at, undoneBy: actor };
}

/** Puts back the Change undone most recently, if nothing newer has been done since. */
export function redo(file: BoardFile): ChangeInfo {
  const row = file.one<ChangeRow>("SELECT * FROM changes WHERE undone_at IS NOT NULL AND dead = 0 ORDER BY id ASC LIMIT 1");
  if (!row) throw new HistoryError("Nothing to redo.");
  run(file, () => {
    file.applyUntracked((w) => forward(w, JSON.parse(row.ops) as RowOp[]));
    file.db.prepare("UPDATE changes SET undone_at = NULL, undone_by = NULL WHERE id = ?").run(row.id);
  });
  return { ...toInfo(row), undoneAt: null, undoneBy: null };
}
