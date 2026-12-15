import { describe, expect, it } from "vitest";
import { agentTools } from "@itonox/core/commands";
import { agentToolSpecs } from "@itonox/agent/bridge";
import { toolStep } from "@itonox/agent/tools";
import { coreToolDefs, coreToolNames } from "@itonox/agent/ui/schemas";
import { z } from "zod";

const commands = coreToolNames.map((name) => ({
  id: `agent.${name}`,
  title: name,
  palette: false as const,
  args: z.object(coreToolDefs[name].inputSchema),
  agent: { name, ...coreToolDefs[name] },
  run: () => null,
}));
const specs = agentToolSpecs(agentTools(commands, () => true));

describe("agent tool specs", () => {
  it("turn every tool's schema into JSON Schema", () => {
    expect(specs.length).toBe(Object.keys(coreToolDefs).length);
    for (const spec of specs) expect(spec.inputSchema.type).toBe("object");
    const setProperty = specs.find((spec) => spec.name === "set_property")!;
    expect(Object.keys(setProperty.inputSchema.properties as object)).toContain("noteIds");
    expect(setProperty.inputSchema.required).toEqual(["propertyId"]);
  });

  it("names tools by their override and lists only commands that hold", () => {
    expect(specs.every((spec) => !spec.name.includes("."))).toBe(true);
    expect(agentTools(commands, () => false)).toEqual([]);
  });

  it("describes a tool call from its spec", () => {
    expect(toolStep(specs, "find_notes", { query: "plan" })).toEqual({
      label: "Searched notes",
      detail: "plan",
    });
    expect(toolStep(specs, "edit_canvas", { delete: ["a"], add: [{}, {}] }).detail).toBe(
      "delete 1, add 2",
    );
    expect(toolStep(specs, "read_me", {}).label).toBe("Read Excalidraw reference");
  });
});
