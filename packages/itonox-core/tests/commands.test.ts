import { describe, expect, it } from "vitest";
import {
  agentTools, candidatesFor, dispatchKey, keyLabelFor, menuItems,
  normalizeCombo, resolveKeybindings, validateCommand, visibleInPalette,
} from "../src/commands/index";
import type { CommandSpec, KeybindingSpec } from "../src/commands/index";

/** Simple test predicate so core tests stay independent of `@itonox/query/when`. */
const predicate = (truthy: readonly string[]) => (when?: string) => {
  if (!when) return true;
  if (when.startsWith("!")) return !truthy.includes(when.slice(1));
  return truthy.includes(when);
};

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
    expect(dispatchKey("Mod+[", defaults, predicate(["canvasFocused"]))).toBeUndefined();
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
    const t = predicate(["open"]);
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
    expect(menuItems("tab/context", items, predicate([])).map((i) => i.command)).toEqual(["b", "a", "c"]);
  });
});
