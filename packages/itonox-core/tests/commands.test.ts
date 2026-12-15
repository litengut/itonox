import { describe, expect, it } from "vitest";
import {
  agentTools, candidatesFor, dispatchKey, evaluateWhen, keyLabelFor, menuItems,
  normalizeCombo, resolveKeybindings, validateCommand, visibleInPalette,
} from "../src/commands/index";
import type { CommandSpec, KeybindingSpec } from "../src/commands/index";

const ctx = (values: Record<string, unknown>) => (key: string) => values[key];

describe("evaluateWhen", () => {
  it("handles operators", () => {
    const r = ctx({ a: true, b: false, kind: "canvas", n: 2 });
    expect(evaluateWhen(undefined, r)).toBe(true);
    expect(evaluateWhen("", r)).toBe(true);
    expect(evaluateWhen("a && !b", r)).toBe(true);
    expect(evaluateWhen("b || missing", r)).toBe(false);
    expect(evaluateWhen("!(a && b)", r)).toBe(true);
    expect(evaluateWhen("kind == canvas", r)).toBe(true);
    expect(evaluateWhen('kind != "canvas"', r)).toBe(false);
    expect(evaluateWhen("n > 1 && n <= 2 && n < 3 && n >= 2", r)).toBe(true);
    expect(evaluateWhen("a || b && b", r)).toBe(true);
    expect(evaluateWhen("a &&", r)).toBe(false);
  });
});

describe("keybindings", () => {
  const defaults: KeybindingSpec[] = [
    { key: "Mod+K", command: "workbench.palette" },
    { key: "Mod+[", command: "nav.back", when: "!canvasFocused" },
    { key: "Mod+K", command: "ext.thing", weight: "extension" },
  ];
  it("resolves overrides", () => {
    const b = resolveKeybindings(defaults, [
      { command: "workbench.palette", key: "Mod+K", remove: true },
      { command: "mine.cmd", key: "shift+mod+K", args: 1 },
    ]);
    expect(b.map((x) => x.command)).toEqual(["nav.back", "ext.thing", "mine.cmd"]);
    expect(candidatesFor("Mod+Shift+K", b)[0]!.command).toBe("mine.cmd");
    expect(candidatesFor("Mod+K", b).map((x) => x.command)).toEqual(["ext.thing"]);
  });
  it("dispatches by when and weight", () => {
    const yes = () => true;
    expect(dispatchKey("Mod+K", defaults, yes)?.command).toBe("ext.thing");
    expect(dispatchKey("Mod+[", defaults, (w) => evaluateWhen(w, ctx({ canvasFocused: true })))).toBeUndefined();
    expect(dispatchKey("Mod+[", defaults, yes)).toEqual({ command: "nav.back", args: undefined });
    expect(keyLabelFor("nav.back", defaults)).toBeTruthy();
    expect(keyLabelFor("none", defaults)).toBeUndefined();
    expect(normalizeCombo("shift+cmd+j")).toBe("Mod+Shift+J");
  });
});

describe("registry and menus", () => {
  const cmd = (id: string, extra: Partial<CommandSpec> = {}): CommandSpec => ({
    id, title: id, run: () => {}, ...extra,
  });
  it("validates", () => {
    expect(validateCommand(cmd("git.sync"), "git")).toBeUndefined();
    expect(validateCommand(cmd("sync"), "git")).toBeTruthy();
    expect(validateCommand(cmd("other.sync"), "git")).toBeTruthy();
    expect(validateCommand(cmd("workbench.palette"), "git")).toBeUndefined();
  });
  it("filters palette and agent tools", () => {
    const t = (w?: string) => evaluateWhen(w, ctx({ open: true }));
    expect(visibleInPalette(cmd("a.b", { palette: false }), t)).toBe(false);
    expect(visibleInPalette(cmd("a.b", { when: "closed" }), t)).toBe(false);
    const agent = { description: "d", label: "l" };
    const tools = agentTools([cmd("a.x", { agent }), cmd("a.y"), cmd("a.z", { agent, when: "closed" })], t);
    expect(tools).toEqual([{ id: "a.x", name: "a.x", description: "d", label: "l", detail: undefined, inputSchema: undefined }]);
    const named = agentTools([cmd("a.x", { agent: { ...agent, name: "do_x" } })], t);
    expect(named.map((tool) => [tool.id, tool.name])).toEqual([["a.x", "do_x"]]);
  });
  it("sorts menu items", () => {
    const items = [
      { menu: "tab/context", command: "c", group: "b", order: 1 },
      { menu: "tab/context", command: "a", group: "a", order: 2 },
      { menu: "tab/context", command: "b", group: "a", order: 1 },
      { menu: "note/context", command: "x" },
      { menu: "tab/context", command: "hidden", when: "no" },
    ];
    expect(menuItems("tab/context", items, (w) => evaluateWhen(w, ctx({}))).map((i) => i.command)).toEqual(["b", "a", "c"]);
  });
  it("handles boolean literals in when expressions", () => {
    expect(evaluateWhen("true", ctx({}))).toBe(true);
    expect(evaluateWhen("false", ctx({}))).toBe(false);
    expect(evaluateWhen("!false && true", ctx({}))).toBe(true);
  });
});
