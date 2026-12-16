import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Wall } from "../src/wall.js";
import { runCli } from "../src/commands.js";
import { runOps } from "../src/ops.js";
import { wallsFolder } from "../src/recent.js";
import { personalSettings, personalStamp, resetPersonal, setPersonal } from "../src/settings/personal.js";
import { WALL, checkValue, defaults, PERSONAL, SettingsError } from "../src/settings/spec.js";
import { closeLater, tempDir } from "./tmp.js";

const envIn = (dir: string) => ({ WALLMAP_HOME: join(dir, "home"), WALLMAP_WALLS: join(dir, "walls") });

describe("settings spec", () => {
  it("describes every setting once: label, hint, group and a default that passes its own check", () => {
    for (const specs of [PERSONAL, WALL]) {
      for (const [key, s] of Object.entries(specs)) {
        expect(s.label, key).toBeTruthy();
        expect(s.hint, key).toBeTruthy();
        expect(s.group, key).toBeTruthy();
        if (key !== "name") expect(checkValue(specs, key, s.default), key).toBe(s.default);
      }
    }
    expect(Object.keys(PERSONAL)).toEqual(expect.arrayContaining(["theme", "colourBlindPalette", "animation", "wallsFolder", "zoomOnOpen", "showCaptions", "showLinkLabels", "newImageSize", "movingImages"]));
    expect(PERSONAL.movingImages).toMatchObject({ group: "On the Wall", default: "loop", field: { type: "enum", choices: [{ value: "loop", label: "Loop" }, { value: "once", label: "Play once" }, { value: "paused", label: "Paused" }] } });
    expect(Object.keys(WALL)).toEqual(["name", "description", "placeholderPalette", "drawLinks"]);
    expect(Object.keys(PERSONAL).filter((k) => k in WALL)).toEqual([]);
  });

  it("checks values by type and says what is allowed", () => {
    expect(checkValue(PERSONAL, "theme", "dark")).toBe("dark");
    expect(() => checkValue(PERSONAL, "theme", "pink")).toThrow(/one of: auto, light, dark/);
    expect(checkValue(PERSONAL, "showLinkLabels", "off")).toBe(false);
    expect(() => checkValue(PERSONAL, "showLinkLabels", "maybe")).toThrow(SettingsError);
    expect(checkValue(WALL, "placeholderPalette", "blue")).toBe("#4B7CB8");
    expect(checkValue(WALL, "placeholderPalette", "AUTO")).toBe("auto");
    expect(() => checkValue(WALL, "placeholderPalette", "nonsense")).toThrow(/auto/);
    expect(() => checkValue(PERSONAL, "nope", "x")).toThrow(/No setting called "nope"/);
    expect(defaults(WALL).drawLinks).toBe(true);
  });
});

describe("personal settings file", () => {
  it("starts at the defaults, writes only what differs, and survives a damaged file", () => {
    const dir = tempDir();
    const env = envIn(dir);
    expect(personalSettings(env).theme).toBe("auto");
    expect(personalStamp(env)).toBe(0);
    expect(setPersonal({ theme: "dark", showLinkLabels: "off", zoomOnOpen: "last" }, env)).toMatchObject({ theme: "dark", showLinkLabels: false, zoomOnOpen: "last" });
    expect(JSON.parse(readFileSync(join(env.WALLMAP_HOME, "settings.json"), "utf8"))).toEqual({ theme: "dark", showLinkLabels: false, zoomOnOpen: "last" });
    expect(personalStamp(env)).toBeGreaterThan(0);
    setPersonal({ theme: "auto" }, env);
    expect(JSON.parse(readFileSync(join(env.WALLMAP_HOME, "settings.json"), "utf8"))).not.toHaveProperty("theme");
    expect(() => setPersonal({ theme: "dark", animation: "wild" }, env)).toThrow(SettingsError);
    expect(personalSettings(env).animation).toBe("system"); // all or none
    resetPersonal(["zoomOnOpen"], env);
    expect(personalSettings(env).zoomOnOpen).toBe("fit");
    resetPersonal(undefined, env);
    expect(personalSettings(env).showLinkLabels).toBe(true);
    writeFileSync(join(env.WALLMAP_HOME, "settings.json"), "{ not json");
    expect(personalSettings(env).theme).toBe("auto");
  });

  it("moves the Walls folder (empty means the default folder)", () => {
    const dir = tempDir();
    const env = envIn(dir);
    expect(wallsFolder(env)).toBe(env.WALLMAP_WALLS);
    setPersonal({ wallsFolder: join(dir, "mine") }, env);
    expect(wallsFolder(env)).toBe(join(dir, "mine"));
    resetPersonal(["wallsFolder"], env);
    expect(wallsFolder(env)).toBe(env.WALLMAP_WALLS);
  });
});

describe("per-Wall settings", () => {
  const make = () => {
    const dir = tempDir();
    return closeLater(Wall.create(join(dir, "s.wallmap"), "Seeds", "cli"));
  };

  it("defaults, then a change is one Change that Undo and Redo take back and forth", () => {
    const b = make();
    expect(b.settings()).toEqual({ name: "Seeds", description: "", placeholderPalette: "auto", drawLinks: true });
    const before = b.history().length;
    b.setSettings({ drawLinks: false, placeholderPalette: "green", description: "Fruit and seed notes" });
    expect(b.history()).toHaveLength(before + 1);
    expect(b.history()[0]!.summary).toMatch(/drawLinks, placeholderPalette, description|Changed Wall settings/);
    expect(b.settings()).toEqual({ name: "Seeds", description: "Fruit and seed notes", placeholderPalette: "#5E9E6B", drawLinks: false });
    expect(b.scene().settings.drawLinks).toBe(false);
    b.undo();
    expect(b.settings()).toEqual({ name: "Seeds", description: "", placeholderPalette: "auto", drawLinks: true });
    b.redo();
    expect(b.settings().drawLinks).toBe(false);
  });

  it("renames through settings, refuses an empty name, and records nothing when nothing changes", () => {
    const b = make();
    b.setSettings({ name: "Orchard" });
    expect(b.name).toBe("Orchard");
    b.undo();
    expect(b.name).toBe("Seeds");
    expect(() => b.setSettings({ name: "  " })).toThrow(/needs a name/);
    const n = b.history().length;
    b.setSettings({ drawLinks: true });
    expect(b.history()).toHaveLength(n);
  });

  it("reset removes the stored values (the name stays) and can be undone", () => {
    const b = make();
    b.setSettings({ name: "Orchard", drawLinks: false });
    b.resetSettings();
    expect(b.settings()).toEqual({ name: "Orchard", description: "", placeholderPalette: "auto", drawLinks: true });
    b.undo();
    expect(b.settings().drawLinks).toBe(false);
  });

  it("an AI cannot change personal settings, through the Wall or through ops", async () => {
    const b = make();
    expect(() => b.setSettings({ theme: "dark" })).toThrow(/personal setting/);
    await expect(runOps(b, [{ op: "wall_settings", settings: { wallsFolder: "C:/x" } }])).rejects.toThrow(/personal setting/);
    await runOps(b, [{ op: "wall_settings", settings: { drawLinks: false } }]);
    expect(b.settings().drawLinks).toBe(false);
    await runOps(b, [{ op: "wall_settings_reset" }]);
    expect(b.settings().drawLinks).toBe(true);
    expect(() => b.setSettings({ drawLinks: "maybe" })).toThrow(/on or off/);
  });

  it("is read back by a Wall opened later", () => {
    const dir = tempDir();
    const path = join(dir, "again.wallmap");
    const a = Wall.create(path, "Again", "mcp");
    a.setSettings({ description: "kept in the file" });
    a.close();
    const b = closeLater(Wall.open(path, "cli"));
    expect(b.settings().description).toBe("kept in the file");
  });
});

describe("wallmap settings", () => {
  function setup() {
    const dir = tempDir();
    const env = envIn(dir);
    const wallmap = async (...argv: string[]) => {
      let out = "";
      let err = "";
      const code = await runCli(argv, { out: (t) => (out += t), err: (t) => (err += t), env });
      return { code, out, err };
    };
    return { dir, env, wallmap };
  }

  it("lists, gets, sets and resets personal settings without needing a Wall", async () => {
    const { env, wallmap } = setup();
    const all = await wallmap("settings", "--personal");
    expect(all.code).toBe(0);
    expect(all.out).toMatch(/theme: auto/);
    expect((await wallmap("settings", "set", "theme", "dark")).out).toMatch(/theme is now dark \(personal\)/);
    expect((await wallmap("settings", "get", "theme")).out).toBe("dark\n");
    expect(personalSettings(env).theme).toBe("dark");
    expect((await wallmap("settings", "set", "showLinkLabels", "off", "--personal")).code).toBe(0);
    const bad = await wallmap("settings", "set", "theme", "pink");
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/one of: auto, light, dark/);
    expect((await wallmap("settings", "reset", "--personal")).out).toMatch(/back to the defaults/);
    expect(personalSettings(env).theme).toBe("auto");
    expect((await wallmap("settings", "reset")).code).toBe(2);
  });

  it("has Moving Images in the settings list, and checks its values", async () => {
    const { env, wallmap } = setup();
    expect((await wallmap("settings", "--personal")).out).toMatch(/movingImages: loop/);
    expect((await wallmap("settings", "set", "movingImages", "once")).out).toMatch(/movingImages is now once/);
    expect(personalSettings(env).movingImages).toBe("once");
    const bad = await wallmap("settings", "set", "movingImages", "bounce");
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/one of: loop, once, paused/);
  });

  it("sets this Wall's settings as undoable Changes", async () => {
    const { dir, wallmap } = setup();
    const wall = join(dir, "b.wallmap");
    await wallmap("new", wall);
    expect((await wallmap("settings", "set", "drawLinks", "off", "--wall", wall)).out).toMatch(/drawLinks is now off \(this Wall\)/);
    expect((await wallmap("settings", "get", "drawLinks", "--this-wall", "--wall", wall)).out).toBe("off\n");
    expect((await wallmap("settings", "set", "description", "A", "short", "note", "--this-wall", "--wall", wall)).out).toMatch(/A short note/);
    const shown = (await wallmap("settings", "--this-wall", "--wall", wall)).out;
    expect(shown).toMatch(/drawLinks: off/);
    expect(shown).not.toMatch(/theme/);
    expect((await wallmap("history", "--wall", wall)).out).toMatch(/cli: Changed Wall settings: drawLinks/);
    await wallmap("undo", "--wall", wall);
    await wallmap("undo", "--wall", wall);
    expect((await wallmap("settings", "get", "drawLinks", "--this-wall", "--wall", wall)).out).toBe("on\n");
    await wallmap("settings", "set", "drawLinks", "off", "--wall", wall);
    expect((await wallmap("settings", "reset", "--this-wall", "--wall", wall)).out).toMatch(/back to the defaults/);
    expect((await wallmap("settings", "get", "drawLinks", "--this-wall", "--wall", wall)).out).toBe("on\n");
    expect((await wallmap("settings", "get", "nope", "--this-wall", "--wall", wall)).code).toBe(1);
  });

  it("reads the folder setting from an older settings.json that calls it boardsFolder", () => {
    const dir = tempDir();
    const env = envIn(dir);
    mkdirSync(env.WALLMAP_HOME, { recursive: true });
    writeFileSync(join(env.WALLMAP_HOME, "settings.json"), JSON.stringify({ boardsFolder: join(dir, "old-folder"), theme: "dark" }));
    expect(personalSettings(env).wallsFolder).toBe(join(dir, "old-folder"));
    expect(wallsFolder(env)).toBe(join(dir, "old-folder"));
    setPersonal({ showLinkLabels: false }, env);
    const written = JSON.parse(readFileSync(join(env.WALLMAP_HOME, "settings.json"), "utf8"));
    expect(written).toEqual({ theme: "dark", wallsFolder: join(dir, "old-folder"), showLinkLabels: false });
  });
});
