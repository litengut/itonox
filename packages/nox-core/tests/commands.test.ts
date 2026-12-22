import { describe, expect, it } from "vitest";
import {
  agentTools, candidatesFor, keyLabelFor,
  normalizeCombo, resolveKeybindings, visibleInPalette,
} from "../src/commands/index";
import type { CommandSpec, KeybindingSpec } from "../src/commands/index";

/** Simple test predicate so core tests stay independent of `@nox/query/when`. */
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
  it("ranks by weight and labels", () => {
    expect(candidatesFor("Mod+K", defaults).map((x) => x.command)).toEqual(["ext.thing", "workbench.palette"]);
    expect(keyLabelFor("nav.back", defaults)).toBeTruthy();
    expect(keyLabelFor("none", defaults)).toBeUndefined();
    expect(normalizeCombo("shift+cmd+j")).toBe("Mod+Shift+J");
  });
});

describe("registry", () => {
  const cmd = (id: string, extra: Partial<CommandSpec> = {}): CommandSpec => ({
    id, title: id, run: () => {}, ...extra,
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
});
