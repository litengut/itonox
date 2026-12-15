import { describe, expect, it } from "vitest";
import { isFreeDrawElement, newFreeDrawElement } from "@excalidraw/element";
import type { ExcalidrawFreeDrawElement } from "@excalidraw/element/types";
import { pointFrom, type LocalPoint } from "@excalidraw/math";
import { getFreeDrawSvgPath } from "../../../packages/element/src/freedrawPath";
import { pageToCanvas } from "../src/format/canvas";
import type { NativeObject, Revision, Store } from "../src/format/parser/binary";
import { projectSection } from "../src/format/parser/projection";

const HIMETRIC_PER_PX = 2540 / 96;

const rounded = (points: readonly (readonly number[])[]) =>
  points.map((point) => point.map((value) => Math.round(value * 1e6) / 1e6));

function float32(value: number) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, value, true);
  return bytes;
}

function guidBytes(guid: string) {
  const hex = guid.replace(/-/g, "");
  const raw = Array.from({ length: 16 }, (_, index) =>
    parseInt(hex.slice(index * 2, index * 2 + 2), 16),
  );
  // Mixed-endian layout, matching Cursor.guid().
  return Uint8Array.from([
    raw[3]!,
    raw[2]!,
    raw[1]!,
    raw[0]!,
    raw[5]!,
    raw[4]!,
    raw[7]!,
    raw[6]!,
    ...raw.slice(8),
  ]);
}

function multiByte(values: number[]) {
  const out: number[] = [];
  const uint = (value: number) => {
    do {
      const byte = value & 0x7f;
      value = Math.floor(value / 128);
      out.push(value ? byte | 0x80 : byte);
    } while (value);
  };
  uint(values.length * 2);
  for (const value of values) uint(value < 0 ? -value * 2 + 1 : value * 2);
  return Uint8Array.from(out);
}

function dimensions(...guids: string[]) {
  const bytes = new Uint8Array(guids.length * 32);
  guids.forEach((guid, index) => bytes.set(guidBytes(guid), index * 32));
  return bytes;
}

const X = "598a6a8f-52c0-4ba0-93af-af357411a561";
const Y = "b53f9f75-04e0-4498-a7ee-c30dbb5a9011";
const PRESSURE = "7307502d-f9f4-4e18-b3f2-2ce1b1a3610c";

function store(pageObjects: Record<string, NativeObject>): Store {
  const revision = (
    roots: Map<number, string>,
    objects: Record<string, NativeObject>,
  ): Revision => ({
    dependency: "",
    roots,
    objects: () => new Map(Object.entries(objects)),
  });
  const section = revision(new Map([[1, "section"]]), {
    section: {
      jcid: 0x60007,
      properties: new Map([[0x24001c20, ["series"]]]),
    },
    series: {
      jcid: 0x60008,
      properties: new Map([[0x2c001d63, ["page-space"]]]),
    },
  });
  const page = revision(new Map([[1, "manifest"]]), {
    manifest: {
      jcid: 0x60037,
      properties: new Map([[0x24001c1f, ["page"]]]),
    },
    ...pageObjects,
  });
  return {
    current: new Map([
      ["section-space", section],
      ["page-space", page],
    ]),
    revisions: new Map(),
    files: new Map(),
  };
}

function inkPage() {
  return store({
    page: {
      jcid: 0x6000b,
      properties: new Map([[0x24001c20, ["ink"]]]),
    },
    ink: {
      jcid: 0x60014,
      properties: new Map<number, Uint8Array | string[]>([
        [0x14001c14, float32(1)], // 48 px from the page's left edge
        [0x14001c15, float32(2)], // 96 px from the page's top edge
        [0x20003415, ["ink-data"]],
      ]),
    },
    "ink-data": {
      jcid: 0x2003b,
      properties: new Map([[0x24003416, ["pen", "marker"]]]),
    },
    pen: {
      jcid: 0x20047,
      properties: new Map<number, Uint8Array | string[]>([
        // First sample absolute, the rest deltas. X values, Y values, pressures.
        [0x1c00340b, multiByte([2540, 254, -127, 1270, 0, 254, 100, 200, 300])],
        [0x20003409, ["pen-style"]],
      ]),
    },
    "pen-style": {
      jcid: 0x120048,
      properties: new Map([
        [0x1c00340a, dimensions(X, Y, PRESSURE)],
        [0x1400340c, float32(4 * HIMETRIC_PER_PX)], // 4 px pen
        [0x1400340d, float32(4 * HIMETRIC_PER_PX)],
        [0x1400340f, Uint8Array.from([0x12, 0x34, 0x56, 0])],
      ]),
    },
    marker: {
      jcid: 0x20047,
      properties: new Map<number, Uint8Array | string[]>([
        [0x1c00340b, multiByte([0, 2540, 0, 0])],
        [0x20003409, ["marker-style"]],
      ]),
    },
    "marker-style": {
      jcid: 0x120048,
      properties: new Map([
        [0x1c00340a, dimensions(X, Y)],
        [0x1400340c, float32(10 * HIMETRIC_PER_PX)],
        [0x0c003412, Uint8Array.of(1)],
        [0x0c003414, Uint8Array.of(128)],
      ]),
    },
  });
}

describe("@itonox/onenote ink", () => {
  it("decodes delta-encoded HIMETRIC strokes with their pen style", () => {
    const { snapshot } = projectSection("fsshttpb", inkPage());
    const [page] = snapshot.pages;
    expect(page!.visuals).toBeUndefined();
    const [ink] = page!.inks!;
    expect(ink).toMatchObject({ id: "ink", x: 48, y: 96 });
    const [pen, marker] = ink!.strokes;
    expect(rounded(pen!.points)).toEqual([
      [96, 48],
      [105.6, 48],
      [100.8, 57.6],
    ]);
    expect(pen!.width).toBeCloseTo(4);
    expect(pen!.color).toBe("#123456");
    expect(pen!.opacity).toBe(1);
    expect(pen!.highlighter).toBeUndefined();
    expect(rounded(marker!.points)).toEqual([
      [0, 0],
      [96, 0],
    ]);
    expect(marker!.width).toBeCloseTo(10);
    expect(marker!.highlighter).toBe(true);
    expect(marker!.opacity).toBeCloseTo(127 / 255);
  });

  it("renders ink as constant-width Excalidraw freehand strokes", async () => {
    const { snapshot } = projectSection("fsshttpb", inkPage());
    const canvas = await pageToCanvas(
      snapshot.pages[0]!,
      undefined,
      async () => [],
    );
    const strokes = canvas.elements.filter(
      (element): element is typeof element & ExcalidrawFreeDrawElement =>
        isFreeDrawElement(element),
    );
    expect(strokes).toHaveLength(2);
    expect(canvas.warnings).toEqual([]);
    const pen = strokes.find((element) => element.strokeColor === "#123456")!;
    expect(pen.x).toBeCloseTo(48 + 96);
    expect(pen.y).toBeCloseTo(96 + 48);
    expect(rounded(pen.points)).toEqual([
      [0, 0],
      [9.6, 0],
      [4.8, 9.6],
    ]);
    expect(pen.width).toBeCloseTo(9.6);
    expect(pen.height).toBeCloseTo(9.6);
    // Excalidraw draws freedraw at strokeWidth * 4.25 when thinning is off.
    expect(pen.strokeWidth * 4.25).toBeCloseTo(4);
    expect(pen.customData?.strokeOptions.centerline).toBe(true);
    expect(pen.customData?.strokeOptions.options.thinning).toBe(0);
    expect(pen.customData?.oneNote).toEqual({
      pageId: "page-space",
      objectId: "ink",
    });
    const marker = strokes.find((element) => element !== pen)!;
    expect(marker.strokeWidth * 4.25).toBeCloseTo(10);
    expect(marker.opacity).toBe(50);
    expect(marker.customData?.strokeOptions.highlighter).toBe(true);
    expect(pen.groupIds).toEqual(marker.groupIds);
    expect(pen.groupIds).toHaveLength(1);
    // Highlighter strokes sit beneath pen strokes.
    expect(canvas.elements.indexOf(marker)).toBeLessThan(
      canvas.elements.indexOf(pen),
    );
  });

  it("offsets strokes in nested ink groups by each child's position", () => {
    const objects = inkPage().current.get("page-space")!.objects() as Map<
      string,
      NativeObject
    >;
    const nested = Object.fromEntries(objects);
    nested.page = {
      jcid: 0x6000b,
      properties: new Map([[0x24001c20, ["group"]]]),
    };
    nested.group = {
      jcid: 0x60014,
      properties: new Map([[0x24001c1f, ["ink"]]]),
    };
    const { snapshot } = projectSection("fsshttpb", store(nested));
    const [ink] = snapshot.pages[0]!.inks!;
    expect(ink!.id).toBe("group");
    expect(rounded(ink!.strokes[0]!.points)[0]).toEqual([48 + 96, 96 + 48]);
  });

  it("outlines centre-line ink as round-capped capsules at the pen width", () => {
    const element = newFreeDrawElement({
      type: "freedraw",
      x: 0,
      y: 0,
      simulatePressure: false,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(10, 0),
        pointFrom<LocalPoint>(10, 0),
      ],
      strokeWidth: 4 / 4.25,
      customData: { strokeOptions: { centerline: true } },
    });
    // One capsule: 2 px either side of the segment, half circles at both ends.
    // The duplicate final point adds nothing.
    expect(getFreeDrawSvgPath(element)).toBe(
      "M0 2L10 2A2 2 0 0 0 10 -2L0 -2A2 2 0 0 0 0 2Z",
    );
    expect(
      getFreeDrawSvgPath({
        ...element,
        points: [pointFrom<LocalPoint>(5, 5)],
      }),
    ).toBe("M7 5A2 2 0 1 0 3 5A2 2 0 1 0 7 5Z");
  });
});
