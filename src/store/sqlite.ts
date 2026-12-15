// node:sqlite is built into Node 22 but still prints an "experimental" warning when first loaded.
// It is loaded here, once, with only that warning kept quiet, so the CLI's output stays clean.
import { createRequire } from "node:module";

type SqliteModule = typeof import("node:sqlite");

let loaded: SqliteModule | undefined;

export function sqlite(): SqliteModule {
  if (loaded) return loaded;
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning.message;
    if (/SQLite is an experimental feature/.test(text)) return;
    return (emit as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    loaded = createRequire(import.meta.url)("node:sqlite") as SqliteModule;
  } finally {
    process.emitWarning = emit;
  }
  return loaded;
}
