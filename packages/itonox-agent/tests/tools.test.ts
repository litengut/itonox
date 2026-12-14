import { describe, expect, it } from "vitest";
import { agentToolSpecs, type AgentTool } from "@itonox/core/extensions";
import { toolStep } from "@itonox/agent/tools";
import { coreToolDefs } from "@itonox/agent/ui/schemas";

const specs = agentToolSpecs(
  Object.entries(coreToolDefs).map(
    ([name, def]) => ({ name, ...def, run: () => null }) as unknown as AgentTool,
  ),
);

describe("agent tool specs", () => {
  it("turn every tool's schema into JSON Schema", () => {
    expect(specs.length).toBe(Object.keys(coreToolDefs).length);
    for (const spec of specs) expect(spec.inputSchema.type).toBe("object");
    const setProperty = specs.find((spec) => spec.name === "set_property")!;
    expect(Object.keys(setProperty.inputSchema.properties as object)).toContain("noteIds");
    expect(setProperty.inputSchema.required).toEqual(["propertyId"]);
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
