// The `wallmap` command's actions. runCli takes the arguments and where to write, and returns the
// exit code, so tests can run it without starting a process.
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Wall, WallError, WallFileError, type Image } from "./wall.js";
import { PATTERNS, type Pattern } from "./arrange.js";
import { exportCanvas, importCanvas } from "./canvas.js";
import { pictureFromFile, pictureFromUrl, PictureError, type Picture } from "./images/source.js";
import { wallPathFor, wallsFolder, latestWall, recentWalls, rememberWall } from "./recent.js";
import { runOpen, runServe, ServerUsageError } from "./server/commands.js";
import { runSettings, SettingsUsageError } from "./settings/cli.js";
import { SettingsError } from "./settings/spec.js";
import { VERSION } from "./version.js";

export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  env: NodeJS.ProcessEnv;
}

const HELP = `wallmap ${VERSION}: a local wall of Images

Usage: wallmap <command> [options]   (each command takes --wall <file>; without it, the last Wall used)

  new <name|file> [--name <name>]            Make a Wall (a bare name goes in Documents\\Wallmap, with .wallmap added)
  open [--no-browser] [--port <n>] [--wall <file>] | open --stop
                                             Show the Wall in your browser (starts a local server in the background)
  serve [--port <n>]                         Run that server in this terminal instead of the background
  walls                                     Walls used lately, and those in the default folder
  list [--json]                              The Images on the Wall
  show [image] [--json]                      The Wall, or one Image and its Links and Stack
  add [caption] [--file <f> | --url <u> | --text <t>] [--caption <c>] [--description <d>] [--at x,y] [--size <w[xh]>] [--color <c>]
                                             Add an Image (a picture, or an MP4 / WebM video); with only a Caption it is a Placeholder Image
  caption <image> <text>                     Change an Image's Caption (its short title)
  edit <image> [--caption <c>] [--description <d>]
                                             Change an Image's Caption and/or Description (the longer text; "" clears it)
  color <image> <colour|auto>                Colour a Placeholder Image's tile (a name or #rrggbb)
  move <image>... (--to x,y | --by dx,dy)    Move Images (a Stack moves as one)
  arrange <pattern> [image]... [--gap n]     Lay Images (or the whole Wall) out as a grid, rectangle, row, column, circle or triangle
  resize <image> --size <w[xh]>              Change an Image's size (one side keeps its shape)
  front <image>... | back <image>...         Bring Images to the front or send them to the back
  picture <image> (--file <f> | --url <u>) [--fit]
                                             Give an Image a picture (a Placeholder keeps its place, size, Stack and Links;
                                             --fit takes the picture's shape)
  remove <image>...                          Remove Images (and their Links)
  link <from> <to> [--label <t>] [--color <c>]   An arrow from one Image to another (run again to change label or colour)
  unlink <from> <to>                         Remove that Link
  stack create <name> <image>... | add <stack> <image>... | remove <image>... | delete <stack>
        | fan <stack> | gather <stack> | top <stack> <image> | rename <stack> <name> | list
                                             Stacks: piles of Images that move as one
  settings [get <key> | set <key> <value> | reset] [--personal | --this-wall]
                                             Your settings (theme, folder, captions...) or this Wall's (name, description, colours, Links)
  undo | redo                                Undo the last Change, or put it back
  history [--limit <n>]                      Recent Changes and who made them
  export-canvas <file.canvas>                Write the Wall as JSON Canvas 1.0 (pictures go in a folder beside it)
  import-canvas <file.canvas> [--as <wall>] Read a JSON Canvas into a new Wall (--as), or into this one
  mcp [--wall <file>]                       Serve the MCP tools over stdio (for Claude Code and other AI clients)

Images are named by id (3) or exact Caption. Dashboard: http://127.0.0.1:27896 once \`wallmap open\` has run.
`;

const OPTIONS = {
  wall: { type: "string" },
  board: { type: "string" }, // hidden alias of --wall, so older scripts keep working
  name: { type: "string" },
  file: { type: "string" },
  url: { type: "string" },
  text: { type: "string" },
  caption: { type: "string" },
  description: { type: "string" },
  at: { type: "string" },
  size: { type: "string" },
  color: { type: "string" },
  colour: { type: "string" },
  to: { type: "string" },
  by: { type: "string" },
  label: { type: "string" },
  as: { type: "string" },
  limit: { type: "string" },
  gap: { type: "string" },
  port: { type: "string" },
  json: { type: "boolean" },
  personal: { type: "boolean" },
  "this-wall": { type: "boolean" },
  "this-board": { type: "boolean" }, // hidden alias of --this-wall
  fit: { type: "boolean" },
  stop: { type: "boolean" },
  "no-browser": { type: "boolean" },
  "no-open": { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

class UsageError extends Error {}

function pair(text: string, what: string): [number, number] {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, x]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) throw new UsageError(`${what} takes two numbers, such as 120,80.`);
  return [Number(m[1]), Number(m[2])];
}

function size(text: string): { w: number; h?: number } {
  const one = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (one) return { w: Number(one[1]) };
  const [w, h] = pair(text, "--size");
  return { w, h };
}

async function pictureOf(o: { file?: string; url?: string }): Promise<Picture | undefined> {
  if (o.file && o.url) throw new UsageError("Give --file or --url, not both.");
  if (o.file) return pictureFromFile(o.file);
  if (o.url) return pictureFromUrl(o.url);
  return undefined;
}

function nameFromSource(o: { file?: string; url?: string }): string {
  if (o.file) return basename(o.file, extname(o.file));
  if (o.url) {
    try {
      return decodeURIComponent(basename(new URL(o.url).pathname, extname(new URL(o.url).pathname)));
    } catch {
      return "";
    }
  }
  return "";
}

export async function runCli(argv: string[], io: Io): Promise<number> {
  try {
    return await dispatch(argv, io);
  } catch (error) {
    if (error instanceof UsageError || error instanceof SettingsUsageError || error instanceof SettingsError || error instanceof WallError || error instanceof WallFileError || error instanceof PictureError || error instanceof ServerUsageError) {
      io.err(`${error.message}\n`);
      return error instanceof UsageError || error instanceof SettingsUsageError ? 2 : 1;
    }
    if (error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS")) {
      io.err(`${error.message.split(". ")[0]}. See: wallmap --help\n`);
      return 2;
    }
    throw error;
  }
}

async function dispatch(argv: string[], io: Io): Promise<number> {
  const { values: o, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  o.wall ??= o.board;
  o["this-wall"] ||= o["this-board"];
  // `boards` is the old name of the `walls` command
  const [first, ...rest] = positionals;
  const command = first === "boards" ? "walls" : first;
  if (o.version) {
    io.out(`${VERSION}\n`);
    return 0;
  }
  if (o.help || command === undefined || command === "help") {
    io.out(HELP);
    return 0;
  }
  const colour = o.color ?? o.colour;

  // commands that need no Wall
  if (command === "new") {
    const target = rest[0];
    if (!target) throw new UsageError("Usage: wallmap new <name|file> [--name <name>]");
    const path = wallPathFor(target, io.env);
    mkdirSync(dirname(path), { recursive: true });
    const wall = Wall.create(path, o.name ?? basename(path).replace(/\.wallmap$/i, ""), "cli");
    rememberWall(wall.path, io.env);
    io.out(`Made Wall "${wall.name}" at ${wall.path}\n`);
    wall.close();
    return 0;
  }
  if (command === "walls") {
    const seen = new Set<string>();
    const lines: string[] = [];
    const recent = recentWalls(io.env).filter((p) => existsSync(p));
    for (const p of recent) {
      seen.add(p.toLowerCase());
      lines.push(`${p === recent[0] ? "* " : "  "}${p}`);
    }
    const folder = wallsFolder(io.env);
    if (existsSync(folder)) for (const f of readdirSync(folder)) if (/\.wallmap$/i.test(f) && !seen.has(resolve(folder, f).toLowerCase())) lines.push(`  ${resolve(folder, f)}`);
    io.out(lines.length ? `${lines.join("\n")}\n` : `No Walls yet. Make one with: wallmap new <name>  (it goes in ${folder})\n`);
    return 0;
  }
  if (command === "open" || command === "serve") {
    const args = { wall: o.wall, port: o.port, noOpen: o["no-browser"] || o["no-open"], stop: o.stop };
    return command === "open" ? await runOpen(args, io) : await runServe(args, io);
  }
  if (command === "mcp") {
    const { runMcp } = await import("./mcp/run.js");
    await runMcp(o.wall, io.env);
    return 0;
  }

  if (command === "settings") {
    const openWall = (): Wall => {
      const path = o.wall ? resolve(o.wall) : latestWall(io.env);
      if (!path) throw new UsageError("No Wall to work on. Make one with: wallmap new <name>");
      return Wall.open(path, "cli");
    };
    runSettings(rest, { personal: !!o.personal, thisWall: !!o["this-wall"] }, io.env, openWall, (t) => io.out(t));
    return 0;
  }

  // commands on a Wall
  if (command === "import-canvas" && o.as) {
    const target = wallPathFor(o.as, io.env);
    mkdirSync(dirname(target), { recursive: true });
    const wall = Wall.create(target, basename(target).replace(/\.wallmap$/i, ""), "cli");
    let ok = false;
    try {
      const r = importCanvas(wall, rest[0] ?? "");
      ok = true;
      io.out(`Made Wall "${wall.name}" at ${wall.path}: ${r.images} Images, ${r.links} Links, ${r.stacks} Stacks\n${r.notes.map((n) => `Note: ${n}\n`).join("")}`);
    } finally {
      wall.close();
      // a failed import leaves no empty Wall behind, and only a finished one becomes the last Wall used
      if (ok) rememberWall(wall.path, io.env);
      else rmSync(wall.path, { force: true });
    }
    return 0;
  }
  const path = o.wall ? resolve(o.wall) : latestWall(io.env);
  if (!path) throw new UsageError("No Wall to work on. Make one with: wallmap new <name>");
  const wall = Wall.open(path, "cli");
  try {
    rememberWall(wall.path, io.env);
    return await onWall(wall, command, rest, { ...o, colour }, io);
  } finally {
    wall.close();
  }
}

type Opts = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"] & { colour?: string };

async function onWall(wall: Wall, command: string, rest: string[], o: Opts, io: Io): Promise<number> {
  const out = (t: string) => io.out(`${t}\n`);
  const image = (i: Image) => wall.describe(i);
  switch (command) {
    case "list": {
      const images = wall.images();
      if (o.json) out(JSON.stringify(images, null, 2));
      else out(images.length ? images.map(image).join("\n") : `"${wall.name}" has no Images yet. Add one with: wallmap add --text "Hello"`);
      return 0;
    }
    case "show": {
      if (rest[0] !== undefined) {
        const i = wall.find(rest[0]);
        const links = wall.links().filter((l) => l.from === i.id || l.to === i.id);
        const stack = i.stackId !== null ? wall.stacks().find((s) => s.id === i.stackId) : undefined;
        if (o.json) out(JSON.stringify({ image: i, links, stack }, null, 2));
        else {
          const lines = [image(i)];
          if (i.description) lines.push(`  Description: ${i.description}`);
          for (const l of links) lines.push(`  Link ${l.id}: ${l.from === i.id ? `to ${label(wall, l.to)}` : `from ${label(wall, l.from)}`}${l.label ? ` "${l.label}"` : ""}`);
          if (stack) lines.push(`  Stack "${stack.name}" (${stack.members.length} Images, ${stack.fanned ? "fanned out" : "gathered"}${stack.top === i.id ? ", this one on top" : ""})`);
          out(lines.join("\n"));
        }
        return 0;
      }
      const scene = wall.scene();
      if (o.json) out(JSON.stringify(scene, null, 2));
      else out(`Wall "${scene.name}" at ${wall.path}: ${scene.images.length} Images, ${scene.links.length} Links, ${scene.stacks.length} Stacks`);
      return 0;
    }
    case "add": {
      const given = [o.text, rest.join(" ") || undefined, o.caption].filter((x) => x !== undefined);
      const picture = await pictureOf(o);
      if (o.text !== undefined && picture) throw new UsageError("Give a picture (--file, --url) or text (--text), not both; use --caption to name a picture.");
      const caption = o.caption ?? o.text ?? (rest.join(" ") || nameFromSource(o));
      if (!picture && given.length === 0) throw new UsageError('Usage: wallmap add (--file <f> | --url <u> | --text <t>) [--at x,y] [--size w[xh]]');
      const at = o.at ? pair(o.at, "--at") : undefined;
      const sz = o.size ? size(o.size) : undefined;
      const i = wall.addImage({ caption, picture, x: at?.[0], y: at?.[1], w: sz?.w, h: sz?.h, color: o.colour, description: o.description });
      out(`Added ${picture ? "Image" : "Placeholder Image"} ${image(i)}`);
      return 0;
    }
    case "caption": {
      if (rest.length < 2) throw new UsageError("Usage: wallmap caption <image> <text>");
      out(`Caption now: ${image(wall.setCaption(rest[0]!, rest.slice(1).join(" ")))}`);
      return 0;
    }
    case "edit": {
      if (rest.length !== 1 || (o.caption === undefined && o.description === undefined)) throw new UsageError("Usage: wallmap edit <image> [--caption <c>] [--description <d>]");
      const who = rest[0]!;
      const id = wall.find(who).id;
      // both edits are one Change, so one undo takes both back
      wall.batch(`Edited "${wall.find(who).caption || id}"`, () => {
        if (o.caption !== undefined) wall.setCaption(id, o.caption);
        if (o.description !== undefined) wall.setDescription(id, o.description);
      });
      out(`Edited: ${image(wall.image(id))}`);
      return 0;
    }
    case "color": {
      if (rest.length !== 2) throw new UsageError("Usage: wallmap color <image> <colour|auto>");
      out(image(wall.setColour(rest[0]!, rest[1] === "auto" ? null : rest[1]!)));
      return 0;
    }
    case "arrange": {
      const pattern = rest[0] as Pattern | undefined;
      if (!pattern || !PATTERNS.includes(pattern)) throw new UsageError(`Usage: wallmap arrange <${PATTERNS.join("|")}> [image]... [--gap n]`);
      const gap = o.gap === undefined ? undefined : Number(o.gap);
      if (gap !== undefined && !(gap >= 0)) throw new UsageError("--gap must be a number, zero or more.");
      const who = rest.slice(1);
      const moved = wall.arrange(who.length ? who : "all", pattern, gap);
      out(`Arranged ${moved.length} Image${moved.length === 1 ? "" : "s"} as a ${pattern}`);
      return 0;
    }
    case "move": {
      if (rest.length === 0 || (!o.to && !o.by)) throw new UsageError("Usage: wallmap move <image>... (--to x,y | --by dx,dy)");
      const moved = o.to ? wall.move(rest, (([x, y]) => ({ x, y }))(pair(o.to, "--to"))) : wall.move(rest, (([dx, dy]) => ({ dx, dy }))(pair(o.by!, "--by")));
      out(moved.map(image).join("\n"));
      return 0;
    }
    case "resize": {
      if (rest.length !== 1 || !o.size) throw new UsageError("Usage: wallmap resize <image> --size <w[xh]>");
      const s = size(o.size);
      out(image(wall.resize(rest[0]!, s)));
      return 0;
    }
    case "front":
    case "back": {
      if (rest.length === 0) throw new UsageError(`Usage: wallmap ${command} <image>...`);
      out(wall.order(rest, command).map(image).join("\n"));
      return 0;
    }
    case "picture": {
      if (rest.length !== 1) throw new UsageError("Usage: wallmap picture <image> (--file <f> | --url <u>)");
      const picture = await pictureOf(o);
      if (!picture) throw new UsageError("Give --file or --url.");
      out(image(wall.setPicture(rest[0]!, picture, !o.fit)));
      return 0;
    }
    case "remove": {
      if (rest.length === 0) throw new UsageError("Usage: wallmap remove <image>...");
      const gone = wall.remove(rest);
      out(`Removed ${gone.length} Image${gone.length === 1 ? "" : "s"}: ${gone.map((i) => i.caption || i.id).join(", ")}`);
      return 0;
    }
    case "link": {
      if (rest.length !== 2) throw new UsageError("Usage: wallmap link <from> <to> [--label <t>] [--color <c>]");
      const existing = wall.links().find((l) => l.from === wall.find(rest[0]!).id && l.to === wall.find(rest[1]!).id);
      const l = existing ? wall.updateLink(existing.id, { label: o.label, color: o.colour }) : wall.link(rest[0]!, rest[1]!, { label: o.label, color: o.colour });
      out(`${existing ? "Changed" : "Added"} Link ${l.id}: ${label(wall, l.from)} -> ${label(wall, l.to)}${l.label ? ` "${l.label}"` : ""}`);
      return 0;
    }
    case "unlink": {
      if (rest.length !== 2) throw new UsageError("Usage: wallmap unlink <from> <to>");
      const l = wall.unlink(rest[0]!, rest[1]!);
      out(`Removed Link ${l.id}`);
      return 0;
    }
    case "stack":
      return stackCommand(wall, rest, io);
    case "undo": {
      out(`Undid: ${wall.undo().summary}`);
      return 0;
    }
    case "redo": {
      out(`Redid: ${wall.redo().summary}`);
      return 0;
    }
    case "history": {
      const n = o.limit ? Number(o.limit) : 20;
      const list = wall.history(Number.isInteger(n) && n > 0 ? n : 20);
      out(list.map((c) => `#${c.id} ${c.at.slice(0, 19).replace("T", " ")} ${c.actor}: ${c.summary}${c.undoneAt ? " (undone)" : ""}`).join("\n"));
      return 0;
    }
    case "export-canvas": {
      if (rest.length !== 1) throw new UsageError("Usage: wallmap export-canvas <file.canvas>");
      const r = exportCanvas(wall, rest[0]!);
      out(`Wrote ${r.canvas} (${r.images} Images${r.folder ? `, ${r.pictures} pictures in ${r.folder}` : ""})`);
      return 0;
    }
    case "import-canvas": {
      if (rest.length !== 1) throw new UsageError("Usage: wallmap import-canvas <file.canvas> [--as <wall>]");
      const r = importCanvas(wall, rest[0]!);
      out(`Imported ${r.images} Images, ${r.links} Links, ${r.stacks} Stacks into "${wall.name}"${r.notes.map((n) => `\nNote: ${n}`).join("")}`);
      return 0;
    }
    default:
      throw new UsageError(`Unknown command "${command}". See: wallmap --help`);
  }
}

function stackCommand(wall: Wall, rest: string[], io: Io): number {
  const [sub, ...args] = rest;
  const out = (t: string) => io.out(`${t}\n`);
  const show = (s: { id: number; name: string; members: number[]; fanned: boolean }) => `Stack ${s.id} "${s.name}": ${s.members.length} Images (${s.members.map((m) => label(wall, m)).join(", ")}), ${s.fanned ? "fanned out" : "gathered"}`;
  switch (sub) {
    case "create":
      if (args.length < 3) throw new UsageError("Usage: wallmap stack create <name> <image> <image>...");
      out(`Made ${show(wall.createStack(args[0]!, args.slice(1)))}`);
      return 0;
    case "add":
      if (args.length < 2) throw new UsageError("Usage: wallmap stack add <stack> <image>...");
      out(show(wall.addToStack(args[0]!, args.slice(1))));
      return 0;
    case "remove":
      if (args.length < 1) throw new UsageError("Usage: wallmap stack remove <image>...");
      wall.removeFromStack(args);
      out("Took the Images out of their Stack");
      return 0;
    case "delete":
      if (args.length !== 1) throw new UsageError("Usage: wallmap stack delete <stack>");
      wall.deleteStack(args[0]!);
      out("Dissolved the Stack; its Images stay where they are");
      return 0;
    case "fan":
      if (args.length !== 1) throw new UsageError("Usage: wallmap stack fan <stack>");
      out(show(wall.fan(args[0]!)));
      return 0;
    case "gather":
      if (args.length !== 1) throw new UsageError("Usage: wallmap stack gather <stack>");
      out(show(wall.gather(args[0]!)));
      return 0;
    case "top":
      if (args.length !== 2) throw new UsageError("Usage: wallmap stack top <stack> <image>");
      out(show(wall.setStackTop(args[0]!, args[1]!)));
      return 0;
    case "rename":
      if (args.length < 2) throw new UsageError("Usage: wallmap stack rename <stack> <name>");
      out(show(wall.renameStack(args[0]!, args.slice(1).join(" "))));
      return 0;
    case "list":
    case undefined: {
      const stacks = wall.stacks();
      out(stacks.length ? stacks.map(show).join("\n") : "No Stacks yet.");
      return 0;
    }
    default:
      throw new UsageError(`Unknown stack command "${sub}". Use create, add, remove, delete, fan, gather, top, rename or list.`);
  }
}

function label(wall: Wall, id: number): string {
  const i = wall.images().find((x) => x.id === id);
  return i?.caption ? `"${i.caption}" (${id})` : String(id);
}
