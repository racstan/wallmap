// The MCP server (`wallmap mcp`): a handful of grouped tools over the same Board API the CLI and the
// dashboard use. Each call opens the Board file, does its work and closes it, so an open dashboard
// (another process on the same file) sees every write as it lands. All writes are actor "mcp".
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as z from "zod";
import { Board, BoardError } from "../board.js";
import { type Op, opObject, opShape, runOps } from "../ops.js";
import { boardPathFor, latestBoard, recentBoards, rememberBoard } from "../recent.js";
import { VERSION } from "../version.js";
import { INSTRUCTIONS } from "./instructions.js";

export interface McpOptions {
  /** The Board to work on at the start; otherwise the one used last. */
  board?: string;
  env?: NodeJS.ProcessEnv;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (error: unknown) => ({ content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true as const });

const { op: _op, ...fields } = opShape;

/** tool action -> the op it runs */
const IMAGE_OPS = { add: "add_image", caption: "caption", color: "color", move: "move", resize: "resize", place: "place", order: "order", picture: "picture", remove: "remove" } as const;
const LINK_OPS = { add: "link", update: "update_link", remove: "unlink" } as const;
const STACK_OPS = { create: "stack_create", add: "stack_add", remove: "stack_remove", fan: "stack_fan", gather: "stack_gather", delete: "stack_delete", top: "stack_top", rename: "stack_rename" } as const;

export function createMcpServer(options: McpOptions = {}): McpServer {
  const env = options.env ?? process.env;
  let current: string | undefined = options.board ? resolve(options.board) : latestBoard(env);
  // A Board is "opened" once this connection chose it. Until then reads may use the last-used Board
  // (and say so), but writes are refused: they must never land in a Board nobody chose here.
  let opened = options.board !== undefined;
  const server = new McpServer({ name: "wallmap", version: VERSION }, { instructions: INSTRUCTIONS });

  const withBoard = async <T>(write: boolean, fn: (board: Board) => T | Promise<T>): Promise<T> => {
    if (write && !opened) {
      throw new Error(`No Board has been opened in this connection, so nothing was written. Call boards { action: "open", path } (or create) first.${current ? ` The last-used Board is "${current}".` : ""}`);
    }
    if (!current) throw new Error('No Board is open. Use boards { action: "create", path } or boards { action: "open", path }.');
    const board = Board.open(current, "mcp");
    try {
      rememberBoard(board.path, env);
      return await fn(board);
    } finally {
      board.close();
    }
  };
  const run = <A>(fn: (args: A) => string | Promise<string>) => async (args: A) => {
    try {
      return text(await fn(args));
    } catch (error) {
      return fail(error);
    }
  };
  const read = async (fn: (b: Board) => string) => {
    const out = await withBoard(false, (b) => `${opened ? "" : `(Reading the last-used Board "${b.name}" at ${b.path}. Call boards open to choose one.)\n`}${fn(b)}`);
    return out;
  };
  const write = (ops: Op[], summary?: string) => withBoard(true, async (b) => (await runOps(b, ops, summary)).text);

  server.registerTool(
    "boards",
    {
      title: "Boards",
      description: "Which Board you are working on. list: recent Boards. open: work on an existing .wallmap file. create: make a new Board (and work on it). current: the one in use and what is on it. rename: rename the Board.",
      inputSchema: { action: z.enum(["list", "open", "create", "current", "rename"]), path: z.string().optional().describe("open/create: the .wallmap file (a bare name goes in Documents\\Wallmap)."), name: z.string().optional() },
    },
    run(async ({ action, path, name }) => {
      if (action === "list") {
        const list = recentBoards(env);
        return list.length ? list.map((p) => `${p === current ? "* " : "  "}${p}`).join("\n") : 'No Boards used yet. Make one with boards { action: "create", path }.';
      }
      if (action === "current") return current ? read((b) => `"${b.name}" (${b.path}): ${b.images().length} Images, ${b.links().length} Links, ${b.stacks().length} Stacks`) : "No Board is open.";
      if (action === "rename") return write([{ op: "rename_board", name }]);
      if (!path) throw new Error(`${action} needs path; nothing was opened or made.`);
      if (action === "open") {
        const full = /[\\/]/.test(path) ? resolve(path) : boardPathFor(path, env);
        if (!existsSync(full)) throw new Error(`No Board at ${full}. Make one with boards { action: "create", path }.`);
        const saved = current;
        current = full;
        try {
          const summary = await withBoard(false, (b) => `Working on "${b.name}" (${full}): ${b.images().length} Images`);
          opened = true;
          return summary;
        } catch (error) {
          current = saved;
          throw error;
        }
      }
      const target = boardPathFor(path, env);
      mkdirSync(dirname(target), { recursive: true });
      const board = Board.create(target, name ?? target.replace(/\\/g, "/").split("/").pop()!.replace(/\.wallmap$/i, ""), "mcp");
      opened = true;
      current = board.path;
      rememberBoard(board.path, env);
      const made = board.name;
      board.close();
      return `Made Board "${made}" at ${current}. View it live with: wallmap open --board "${current}"`;
    }),
  );

  server.registerTool(
    "images",
    {
      title: "Images",
      description:
        "Images on the Board. list: all Images (id, Caption, place, size, Stack). show: one Image and its Links. add: new Image (file or url for a picture, or caption only for a Placeholder Image; x, y, width, height optional). " +
        "caption, color, move (x,y or dx,dy), resize (width and/or height), place (x,y,width,height), order (position front|back), picture (give an Image a picture), remove.",
      inputSchema: { action: z.enum(["list", "show", ...(Object.keys(IMAGE_OPS) as (keyof typeof IMAGE_OPS)[])]), ...fields },
    },
    run(async ({ action, ...args }) => {
      if (action === "list") return read((b) => (b.images().map((i) => b.describe(i)).join("\n") || "No Images yet."));
      if (action === "show") {
        return read((b) => {
          const i = b.find(args.image ?? "");
          const links = b.links().filter((l) => l.from === i.id || l.to === i.id).map((l) => `  Link ${l.id}: ${l.from} -> ${l.to}${l.label ? ` "${l.label}"` : ""}`);
          return [b.describe(i), ...links].join("\n");
        });
      }
      return write([{ op: IMAGE_OPS[action], ...args }]);
    }),
  );

  server.registerTool(
    "links",
    {
      title: "Links",
      description: "Links (directed arrows) between Images. list. add: from, to, optional label and color. update: label and/or color of the Link from..to (or link id). remove: from, to.",
      inputSchema: { action: z.enum(["list", "add", "update", "remove"]), ...fields },
    },
    run(async ({ action, ...args }) => {
      if (action === "list") return read((b) => b.links().map((l) => `Link ${l.id}: ${l.from} -> ${l.to}${l.label ? ` "${l.label}"` : ""}${l.color ? ` ${l.color}` : ""}`).join("\n") || "No Links yet.");
      return write([{ op: LINK_OPS[action], ...args }]);
    }),
  );

  server.registerTool(
    "stacks",
    {
      title: "Stacks",
      description: "Stacks: named piles of Images that move as one. list. create (name, images), add (stack, images), remove (images leave their Stack), fan / gather (stack), top (stack, image), rename (stack, name), delete (stack; Images stay).",
      inputSchema: { action: z.enum(["list", ...(Object.keys(STACK_OPS) as (keyof typeof STACK_OPS)[])]), ...fields },
    },
    run(async ({ action, ...args }) => {
      if (action === "list") return read((b) => b.stacks().map((s) => `Stack ${s.id} "${s.name}": ${s.members.join(", ")} (top ${s.top}, ${s.fanned ? "fanned out" : "gathered"})`).join("\n") || "No Stacks yet.");
      return write([{ op: STACK_OPS[action], ...args }]);
    }),
  );

  server.registerTool(
    "batch",
    {
      title: "Batch",
      description:
        "Many writes as ONE Change (one undo takes them all back; all or nothing). Each record is an op: add_image, caption, color, move, resize, place, order, picture, remove, link, update_link, unlink, stack_create, stack_add, stack_remove, stack_fan, stack_gather, stack_delete, stack_top, stack_rename, rename_board, board_settings, board_settings_reset. " +
        'Use "as" to name a new Image or Stack and "@name" to use it later in the batch.',
      inputSchema: { summary: z.string().optional(), records: z.array(opObject).min(1).max(2000) },
    },
    run(({ summary, records }) => write(records, summary)),
  );

  server.registerTool(
    "settings",
    {
      title: "Board settings",
      description:
        "This Board's own settings: name, description, placeholderPalette (auto or one colour for every Placeholder Image), drawLinks (true/false). get: the values. set: give values. reset: back to the defaults (the name stays). " +
        "The user's personal settings (theme, folders, captions) cannot be changed here. Undoable like any Change.",
      inputSchema: { action: z.enum(["get", "set", "reset"]), values: z.record(z.string(), z.union([z.string(), z.boolean()])).optional() },
    },
    run(async ({ action, values }) => {
      if (action === "get") return read((b) => Object.entries(b.settings()).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n"));
      if (action === "reset") return write([{ op: "board_settings_reset" }]);
      return write([{ op: "board_settings", settings: values }]);
    }),
  );

  server.registerTool(
    "history",
    {
      title: "History, undo, redo",
      description: "list: recent Changes (who and what). undo: take back the last Change (works on the user's edits too; say so before you do). redo: put the last undone Change back.",
      inputSchema: { action: z.enum(["list", "undo", "redo"]), limit: z.number().int().min(1).max(100).optional() },
    },
    run(({ action, limit }) =>
      withBoard(action !== "list", (b) => {
        if (action === "undo") return `Undid: ${b.undo().summary}`;
        if (action === "redo") return `Redid: ${b.redo().summary}`;
        const list = b.history(limit ?? 10);
        return list.map((c) => `#${c.id} ${c.at.slice(0, 19)} ${c.actor}: ${c.summary}${c.undoneAt ? " (undone)" : ""}`).join("\n") || "No Changes yet.";
      }),
    ),
  );

  return server;
}

export { BoardError };
