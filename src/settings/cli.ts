// `wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-board]`.
// Personal settings are the user's (settings.json in the Wallmap home folder); this-board settings are
// kept in the Board file as undoable Changes. Both come from the table in spec.ts.
import { Board } from "../board.js";
import { personalSettings, resetPersonal, setPersonal } from "./personal.js";
import { BOARD, checkValue, PERSONAL, showValue, SettingsError, type SettingValue, type Specs } from "./spec.js";

export class SettingsUsageError extends Error {}

interface Scope {
  personal: boolean;
  thisBoard: boolean;
}

const lines = (specs: Specs, values: Record<string, SettingValue>): string => Object.entries(specs).map(([k, s]) => `  ${k}: ${showValue(values[k])}   (${s.hint.split(". ")[0]!.replace(/\.$/, "")})`).join("\n");

/** Runs the command. `openBoard` is called only when a Board's settings are needed. */
export function runSettings(args: string[], scope: Scope, env: NodeJS.ProcessEnv, openBoard: () => Board, out: (t: string) => void): void {
  const [sub = "get", key, ...rest] = args;
  const personalVals = () => personalSettings(env) as unknown as Record<string, SettingValue>;
  const both = !scope.personal && !scope.thisBoard;
  if (scope.personal && scope.thisBoard) throw new SettingsUsageError("Give --personal or --this-board, not both.");

  if (sub === "get" && key === undefined) {
    if (!scope.thisBoard) out(`Personal settings (yours, on this computer):\n${lines(PERSONAL, personalVals())}\n`);
    if (!scope.personal) {
      const board = openBoard();
      try {
        out(`${scope.thisBoard ? "" : "\n"}This Board's settings ("${board.name}"):\n${lines(BOARD, board.settings() as unknown as Record<string, SettingValue>)}\n`);
      } finally {
        board.close();
      }
    }
    return;
  }
  if (sub === "get") {
    const where = scope.personal || (both && key! in PERSONAL) ? "personal" : "board";
    if (where === "personal") {
      if (!(key! in PERSONAL)) throw new SettingsError(`No personal setting called "${key}". They are: ${Object.keys(PERSONAL).join(", ")}.`);
      out(`${showValue(personalVals()[key!])}\n`);
      return;
    }
    if (!(key! in BOARD)) throw new SettingsError(`No setting called "${key}". Personal: ${Object.keys(PERSONAL).join(", ")}. This Board: ${Object.keys(BOARD).join(", ")}.`);
    const board = openBoard();
    try {
      out(`${showValue((board.settings() as unknown as Record<string, SettingValue>)[key!])}\n`);
    } finally {
      board.close();
    }
    return;
  }
  if (sub === "set") {
    if (key === undefined || rest.length === 0) throw new SettingsUsageError("Usage: wallmap settings set <key> <value> [--personal | --this-board]");
    const value = rest.join(" ");
    if (scope.personal || (both && key in PERSONAL)) {
      setPersonal({ [key]: value }, env);
      out(`${key} is now ${showValue(personalVals()[key])} (personal)\n`);
      return;
    }
    if (!(key in BOARD)) throw new SettingsError(`No setting called "${key}". Personal: ${Object.keys(PERSONAL).join(", ")}. This Board: ${Object.keys(BOARD).join(", ")}.`);
    checkValue(BOARD, key, value);
    const board = openBoard();
    try {
      const s = board.setSettings({ [key]: value });
      out(`${key} is now ${showValue((s as unknown as Record<string, SettingValue>)[key])} (this Board)\n`);
    } finally {
      board.close();
    }
    return;
  }
  if (sub === "reset") {
    if (both) throw new SettingsUsageError("Say which to reset: wallmap settings reset --personal, or --this-board.");
    if (scope.personal) {
      resetPersonal(key ? [key] : undefined, env);
      out(key ? `${key} is back to its default (personal)\n` : "Personal settings are back to the defaults\n");
      return;
    }
    const board = openBoard();
    try {
      board.resetSettings();
      out("This Board's settings are back to the defaults (its name stays)\n");
    } finally {
      board.close();
    }
    return;
  }
  throw new SettingsUsageError("Usage: wallmap settings [get <key> | set <key> <value> | reset] [--personal | --this-board]");
}
