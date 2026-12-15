import { it, expect } from "vitest";
import { createCanvasTools } from "@itonox/agent/ui/canvasTools";
import { isArrowElement } from "@excalidraw/element";
import { fakeCanvas } from "./fakeCanvas";

it("draws a laid-out diagram with groups as shapes", async () => {
  // jsdom cannot measure SVG text, so Mermaid layout runs on fixed sizes here.
  Object.assign(window.SVGElement.prototype, {
    getBBox: () => ({ x: 0, y: 0, width: 80, height: 20 }),
    getComputedTextLength: () => 80,
  });
  const canvas = fakeCanvas();
  const result = await createCanvasTools().diagram(canvas.api, {
    direction: "right",
    nodes: [{ id: "web", label: "Web \"app\"", shape: "rounded", group: "Frontend" }, { id: "api", label: "API", color: "#a5d8ff" }, { id: "db", label: "DB", shape: "database" }],
    edges: [{ from: "web", to: "api", label: "HTTP | JSON" }, { from: "api", to: "db", dashed: true }],
  });

  expect(result.renderedAsImage).toBeUndefined();
  expect(Object.keys(result.nodes).sort()).toEqual(["api", "db", "web"]);
  const arrows = canvas.all().filter((element) => isArrowElement(element));
  const first = arrows[0];
  expect(arrows).toHaveLength(2);
  expect(first && isArrowElement(first) ? first.startBinding?.elementId : undefined).toBe(result.nodes.web);
  expect(canvas.all()[0]!.id).toBe(result.groupBoxes?.Frontend);
});
