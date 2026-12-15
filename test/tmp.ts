import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dirs: string[] = [];
const open: { close(): void }[] = [];

export function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "wallmap-test-"));
  dirs.push(d);
  return d;
}

/** Closes this Board (or anything with close()) when the test file ends, so its folder can be removed. */
export function closeLater<T extends { close(): void }>(thing: T): T {
  open.push(thing);
  return thing;
}

export function removeTempDirs(): void {
  for (const o of open.splice(0)) {
    try {
      o.close();
    } catch {
      // already closed
    }
  }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

