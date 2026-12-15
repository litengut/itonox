import { describe, expect, it } from "vitest";
import { isArrowElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { createCanvasTools } from "@itonox/agent/ui/canvasTools";

/** Just enough of Excalidraw's imperative API for the canvas tools. */
function fakeApi() {
  let elements: ExcalidrawElement[] = [];
  let updates = 0;
  const api = {
    getSceneElementsIncludingDeleted: () => elements,
    getSceneElements: () => elements.filter((element) => !element.isDeleted),
    getSceneElementsMapIncludingDeleted: () =>
      new Map(elements.map((element) => [element.id, element])),
    updateScene: ({ elements: next }: { elements?: ExcalidrawElement[] }) => {
      if (next) elements = [...next];
      updates++;
    },
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 1200,
      height: 800,
      zoom: { value: 1 },
      viewBackgroundColor: "#ffffff",
      selectedElementIds: {},
      selectedGroupIds: {},
      editingGroupId: null,
    }),
    scrollToContent: () => {},
    addFiles: () => {},
    getFiles: () => ({}),
  };
  return {
    api: api as unknown as ExcalidrawImperativeAPI,
    live: () => elements.filter((element) => !element.isDeleted),
    get: (id: string) => elements.find((element) => element.id === id)!,
    updates: () => updates,
  };
}

describe("canvas tools", () => {
  it("binds arrows to new and existing shapes, with labels", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const first = tools.addElements(canvas.api, [
      { id: "a", type: "rectangle", x: 0, y: 0, width: 120, height: 60, label: "Start" },
    ]);
    const existing = first.ids.a!;
    const second = tools.addElements(canvas.api, [
      { id: "b", type: "ellipse", x: 300, y: 0, width: 120, height: 60, label: "End" },
      { id: "link", type: "arrow", x: 120, y: 30, start: existing, end: "b", label: "goes to" },
    ]);
    const arrow = canvas.get(second.ids.link!);
    expect(isArrowElement(arrow)).toBe(true);
    if (!isArrowElement(arrow)) return;
    expect(arrow.startBinding?.elementId).toBe(existing);
    expect(arrow.endBinding?.elementId).toBe(second.ids.b);
    // The existing shape knows about the arrow, and no stand-in was left behind.
    expect(canvas.get(existing).boundElements).toContainEqual({ id: arrow.id, type: "arrow" });
    expect(canvas.live().filter((element) => element.type === "rectangle")).toHaveLength(1);
    // Labels became bound text.
    const labels = canvas.live().filter((element) => element.type === "text");
    expect(labels.map((element) => (element as { text: string }).text).sort()).toEqual(
      ["End", "Start", "goes to"].sort(),
    );
  });

  it("moves labels and attached arrows with their shape", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const { ids } = tools.addElements(canvas.api, [
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50, label: "A" },
      { id: "b", type: "rectangle", x: 300, y: 0, width: 100, height: 50, label: "B" },
      { id: "ab", type: "arrow", x: 100, y: 25, start: "a", end: "b" },
    ]);
    const label = () =>
      canvas.live().find((element) => (element as { containerId?: string }).containerId === ids.b)!;
    const before = label().x;
    const arrow = () => {
      const element = canvas.get(ids.ab!);
      if (element?.type !== "arrow") throw new Error("expected the arrow");
      return element;
    };
    const arrowBefore = arrow();
    const endBefore = arrowBefore.x + arrowBefore.points.at(-1)![0];
    const result = tools.updateElements(canvas.api, [{ id: ids.b!, x: 500 }]);
    expect(result.updated).toBe(1);
    expect(label().x - before).toBe(200);
    const arrowAfter = arrow();
    expect(arrowAfter.x + arrowAfter.points.at(-1)![0]).toBeGreaterThan(endBefore + 150);
  });

  it("aligns, groups, duplicates, and deletes in single updates", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const { ids } = tools.addElements(canvas.api, [
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50 },
      { id: "b", type: "rectangle", x: 200, y: 80, width: 100, height: 50, label: "B" },
    ]);
    const updates = canvas.updates();
    tools.arrange(canvas.api, { ids: [ids.a!, ids.b!], action: "align_top" });
    expect(canvas.get(ids.b!).y).toBe(0);
    expect(canvas.updates()).toBe(updates + 1);

    const { groupId } = tools.arrange(canvas.api, { ids: [ids.a!, ids.b!], action: "group" }) as {
      groupId: string;
    };
    expect(canvas.get(ids.a!).groupIds).toContain(groupId);

    const { copies } = tools.arrange(canvas.api, { ids: [ids.a!], action: "duplicate" }) as {
      copies: Record<string, string>;
    };
    // Duplicating one member of a group copies the whole group.
    expect(Object.keys(copies).sort()).toEqual([ids.a!, ids.b!].sort());
    expect(canvas.get(copies[ids.a!]!).x).toBeGreaterThan(200);

    const removed = tools.deleteElements(canvas.api, [ids.b!]);
    expect(removed.deleted).toBe(1);
    expect(canvas.get(ids.b!).isDeleted).toBe(true);
    // Its label went with it.
    expect(
      canvas.live().some((element) => (element as { containerId?: string }).containerId === ids.b),
    ).toBe(false);
  });

  it("edits in one batch and reports locked and missing elements", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const { ids } = tools.addElements(canvas.api, [
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50, locked: true },
      { id: "b", type: "text", x: 0, y: 100, text: "old" },
    ]);
    const updates = canvas.updates();
    const result = tools.editCanvas(canvas.api, {
      update: [
        { id: ids.a!, x: 50 },
        { id: ids.b!, text: "new" },
        { id: "nope", x: 1 },
      ],
      add: [{ type: "diamond", x: 400, y: 0, label: "D" }],
    }) as { updated: { updated: number; lockedSkipped?: string[]; missing?: string[] } };
    expect(canvas.updates()).toBe(updates + 1);
    expect(result.updated).toEqual({ updated: 1, lockedSkipped: [ids.a], missing: ["nope"] });
    expect((canvas.get(ids.b!) as { text: string }).text).toBe("new");
  });

  it("draws tables and charts as groups beside existing content", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    tools.addElements(canvas.api, [{ type: "rectangle", x: 0, y: 0, width: 100, height: 100 }]);
    const table = tools.table(canvas.api, { columns: ["Name", "Age"], rows: [["Ada", "36"], ["Alan", "41"]] });
    expect(table.cells).toHaveLength(6);
    expect(table.bounds!.x).toBeGreaterThan(100);
    const chart = tools.chart(canvas.api, {
      type: "column",
      labels: ["Q1", "Q2"],
      series: [{ values: [3, 5] }],
      title: "Sales",
    });
    expect(canvas.live().filter((element) => element.groupIds.includes(chart.groupId)).length).toBeGreaterThan(4);
    const pie = tools.chart(canvas.api, { type: "pie", labels: ["a", "b"], series: [{ values: [1, 3] }] });
    expect(pie.bounds).toBeDefined();
  });

  it("describes connections, searches, and checks layout", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const { ids } = tools.addElements(canvas.api, [
      { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50, label: "Client" },
      { id: "b", type: "rectangle", x: 300, y: 0, width: 100, height: 50, label: "Server" },
      { id: "ab", type: "arrow", x: 100, y: 25, start: "a", end: "b", label: "HTTP" },
      { id: "c", type: "rectangle", x: 350, y: 25, width: 100, height: 50, label: "Overlap" },
    ]);
    const summary = tools.describe(canvas.api);
    expect(summary.connections).toContainEqual(
      expect.objectContaining({
        from: expect.objectContaining({ id: ids.a, label: "Client" }),
        to: expect.objectContaining({ id: ids.b, label: "Server" }),
        label: "HTTP",
      }),
    );
    expect(tools.search(canvas.api, "serv").matches).toEqual([
      expect.objectContaining({ id: ids.b, type: "rectangle" }),
    ]);
    const layout = tools.checkLayout(canvas.api);
    expect(layout.ok).toBe(false);
    expect(layout.overlaps).toContainEqual(
      expect.objectContaining({
        a: expect.objectContaining({ id: ids.b }),
        b: expect.objectContaining({ id: ids.c }),
      }),
    );
  });

  it("restores snapshots", () => {
    const canvas = fakeApi();
    const tools = createCanvasTools();
    const { ids } = tools.addElements(canvas.api, [{ id: "a", type: "rectangle", x: 0, y: 0, width: 10, height: 10 }]);
    tools.snapshot(canvas.api, "note", { action: "save", name: "before" });
    tools.updateElements(canvas.api, [{ id: ids.a!, x: 500 }]);
    tools.addElements(canvas.api, [{ type: "ellipse", x: 0, y: 0, width: 10, height: 10 }]);
    tools.snapshot(canvas.api, "note", { action: "restore", name: "before" });
    expect(canvas.live()).toHaveLength(1);
    expect(canvas.get(ids.a!).x).toBe(0);
    expect(tools.snapshot(canvas.api, "note", { action: "list" }).snapshots).toHaveLength(1);
  });
});
