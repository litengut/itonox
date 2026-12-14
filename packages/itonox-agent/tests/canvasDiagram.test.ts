import { it, expect } from "vitest";
// jsdom cannot measure SVG text, so Mermaid layout runs on fixed sizes here.
import { createCanvasTools } from "@itonox/agent/ui/canvasTools";

it("draws a laid-out diagram with groups as shapes", async () => {
  (window.SVGElement.prototype as any).getBBox = function () { return { x: 0, y: 0, width: 80, height: 20 }; };
  (window.SVGElement.prototype as any).getComputedTextLength = () => 80;
  let elements: any[] = [];
  const api: any = {
    getSceneElementsIncludingDeleted: () => elements,
    getSceneElements: () => elements.filter((e) => !e.isDeleted),
    getSceneElementsMapIncludingDeleted: () => new Map(elements.map((e) => [e.id, e])),
    updateScene: ({ elements: next }: any) => { if (next) elements = [...next]; },
    getAppState: () => ({ scrollX: 0, scrollY: 0, width: 1200, height: 800, zoom: { value: 1 } }),
    scrollToContent: () => {}, addFiles: () => {}, getFiles: () => ({}),
  };
  const result = await createCanvasTools().diagram(api, {
    direction: "right",
    nodes: [{ id: "web", label: "Web \"app\"", shape: "rounded", group: "Frontend" }, { id: "api", label: "API", color: "#a5d8ff" }, { id: "db", label: "DB", shape: "database" }],
    edges: [{ from: "web", to: "api", label: "HTTP | JSON" }, { from: "api", to: "db", dashed: true }],
  });


  expect(result.renderedAsImage).toBeUndefined();
  expect(Object.keys(result.nodes).sort()).toEqual(["api", "db", "web"]);
  const arrows = elements.filter((e) => e.type === "arrow");
  expect(arrows).toHaveLength(2);
  expect(arrows[0].startBinding?.elementId).toBe(result.nodes.web);
  expect(elements[0].id).toBe((result as any).groupBoxes.Frontend);
});
