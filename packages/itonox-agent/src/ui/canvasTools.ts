/**
 * Canvas operations behind Claude's tools. Each one edits a working copy of
 * the live Excalidraw scene and applies it with a single `updateScene`, so a
 * tool call is one undo step and saves like the user's own edits.
 */
import type { Mutable } from "@excalidraw/common/utility-types";
import type { ElementUpdate } from "@excalidraw/element";
import {
  CaptureUpdateAction,
  Scene,
  alignElements,
  convertToExcalidrawElements,
  distributeElements,
  duplicateElements,
  fixBindingsAfterDeletion,
  getBoundTextElement,
  getCommonBounds,
  getElementBounds,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isFrameLikeElement,
  isLinearElement,
  isTextElement,
  moveAllLeft,
  moveAllRight,
  moveOneLeft,
  moveOneRight,
  redrawTextBoundingBox,
  refreshTextDimensions,
  syncMovedIndices,
  updateBoundElements,
  type ExcalidrawElementSkeleton,
} from "@excalidraw/element";
import type {
  Arrowhead,
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawTextElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import { arrayToMap, randomId } from "@excalidraw/common";
import { exportToBlob } from "@excalidraw/excalidraw";
import type {
  AppState,
  BinaryFileData,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import {
  degreesToRadians,
  pointFrom,
  type Degrees,
  type LocalPoint,
  type Radians,
} from "@excalidraw/math";
import type { ToolArgs } from "./schemas";
import { elementText } from "@itonox/canvas/data";

/** The parts of the app state the tools read. */
type CanvasAppState = Pick<
  AppState,
  | "scrollX"
  | "scrollY"
  | "width"
  | "height"
  | "zoom"
  | "viewBackgroundColor"
  | "selectedElementIds"
  | "selectedGroupIds"
  | "editingGroupId"
>;

/** The part of Excalidraw's imperative API the tools use, so tests can fake it honestly. */
export type CanvasApi = Pick<
  ExcalidrawImperativeAPI,
  | "addFiles"
  | "getFiles"
  | "getSceneElements"
  | "getSceneElementsIncludingDeleted"
  | "getSceneElementsMapIncludingDeleted"
  | "scrollToContent"
  | "updateScene"
> & { getAppState: () => CanvasAppState };
type API = CanvasApi;
export type ElementSpec = NonNullable<ToolArgs["edit_canvas"]["add"]>[number];
export type ElementChange = NonNullable<ToolArgs["edit_canvas"]["update"]>[number];

const palette = [
  "#4dabf7",
  "#ff8787",
  "#69db7c",
  "#ffd43b",
  "#b197fc",
  "#ffa94d",
  "#3bc9db",
  "#f783ac",
];
/** Brands plain degrees for Excalidraw's angle type (the only place that does). */
const radians = (degrees: number): Radians => degreesToRadians(degrees as Degrees);
const degrees = (angle: number) => Math.round((angle * 180) / Math.PI);

/** Drops undefined values, which would otherwise override element defaults. */
function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

// ------------------------------------------------------------- the draft

/** A working copy of the scene, applied in one `updateScene`. */
class Draft {
  scene: Scene;
  constructor(readonly api: API) {
    this.scene = new Scene(
      api.getSceneElementsIncludingDeleted().map((element) => ({ ...element })),
    );
  }
  get map(): ElementsMap {
    return this.scene.getElementsMapIncludingDeleted();
  }
  get live() {
    return this.scene.getNonDeletedElements();
  }
  /** A non-deleted element, or undefined. */
  get(id: string) {
    const element = this.map.get(id);
    return element && !element.isDeleted ? element : undefined;
  }
  /** A non-deleted element, or a readable error. */
  need(id: string) {
    const element = this.get(id);
    if (!element) throw new Error(`No element with ID ${id} is on the canvas.`);
    return element;
  }
  /**
   * The elements are `Readonly` in the types; Excalidraw mutates them through
   * `Scene.mutateElement`. The one cast here lifts that, for the working copy.
   */
  mutate<T extends ExcalidrawElement>(element: T, updates: ElementUpdate<T>) {
    this.scene.mutateElement(element as Mutable<T>, updates);
  }
  replace(elements: readonly ExcalidrawElement[]) {
    this.scene.replaceAllElements(elements);
  }
  commit() {
    this.api.updateScene({
      elements: this.scene.getElementsIncludingDeleted(),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }
}

const boundsOf = (elements: readonly ExcalidrawElement[]) => {
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
  };
};

/** Free space beside the existing content, or the top-left of the view. */
function freeSpot(draft: Draft) {
  const content = draft.live;
  if (content.length) {
    const { x, y, width } = boundsOf(content);
    return { x: x + width + 120, y };
  }
  const { scrollX, scrollY } = draft.api.getAppState();
  return { x: Math.round(-scrollX + 80), y: Math.round(-scrollY + 80) };
}

/** Scrolls to new content, zooming out when it doesn't fit the view. */
function reveal(api: API, elements: readonly ExcalidrawElement[]) {
  if (!elements.length) return;
  const { width, height, zoom } = api.getAppState();
  const box = boundsOf(elements);
  const fit = box.width * zoom.value > width * 0.9 || box.height * zoom.value > height * 0.9;
  api.scrollToContent(elements, {
    animate: true,
    ...(fit && { fitToViewport: true, viewportZoomFactor: 0.9 }),
  });
}

// ------------------------------------------------------------ adding

const arrowheads: Record<string, Arrowhead | null> = {
  arrow: "arrow",
  triangle: "triangle",
  bar: "bar",
  circle: "circle",
  diamond: "diamond",
  none: null,
};

function skeletonOf(spec: ElementSpec): ExcalidrawElementSkeleton {
  const fill = spec.fillStyle ?? (spec.backgroundColor ? "solid" : undefined);
  const style = defined({
    id: spec.id,
    x: spec.x,
    y: spec.y,
    width: spec.width,
    height: spec.height,
    angle: spec.angle === undefined ? undefined : radians(spec.angle),
    strokeColor: spec.strokeColor,
    backgroundColor: spec.backgroundColor,
    fillStyle: fill,
    strokeWidth: spec.strokeWidth,
    strokeStyle: spec.strokeStyle,
    roughness: spec.roughness,
    opacity: spec.opacity,
    locked: spec.locked,
  });
  const label = spec.label
    ? defined({
        text: spec.label,
        fontSize: spec.fontSize,
        strokeColor: spec.strokeColor,
        textAlign: spec.textAlign,
      })
    : undefined;
  switch (spec.type) {
    case "text":
      return {
        ...style,
        type: "text",
        x: spec.x,
        y: spec.y,
        text: spec.text ?? spec.label ?? "",
        ...defined({
          fontSize: spec.fontSize,
          textAlign: spec.textAlign,
          subtype: spec.subtype,
          customData: spec.customData,
        }),
      } as ExcalidrawElementSkeleton;
    case "rectangle":
    case "ellipse":
    case "diamond":
      return {
        ...style,
        type: spec.type,
        ...(spec.rounded && { roundness: { type: 3 } }),
        ...(label && { label }),
      } as ExcalidrawElementSkeleton;
    case "arrow":
    case "line": {
      const points = spec.points?.map(([x, y]) => pointFrom<LocalPoint>(x, y));
      const xs = points?.map((point) => point[0]) ?? [];
      const ys = points?.map((point) => point[1]) ?? [];
      return {
        ...style,
        type: spec.type,
        ...(points && {
          points,
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys),
        }),
        ...(spec.rounded && { roundness: { type: 2 } }),
        ...(spec.type === "arrow" && label && { label }),
        ...(spec.start && { start: { id: spec.start } }),
        ...(spec.end && { end: { id: spec.end } }),
        ...(spec.startArrowhead && {
          startArrowhead: arrowheads[spec.startArrowhead],
        }),
        ...(spec.endArrowhead && { endArrowhead: arrowheads[spec.endArrowhead] }),
      } as ExcalidrawElementSkeleton;
    }
    case "frame":
      return {
        ...style,
        type: "frame",
        children: spec.children ?? [],
        ...(spec.name && { name: spec.name }),
      } as ExcalidrawElementSkeleton;
  }
}

/**
 * Builds elements from specs. Arrows may connect to elements in the same
 * call (by their spec id) or to elements already on the canvas.
 */
function buildElements(draft: Draft, specs: ElementSpec[], groupId?: string) {
  const ids = specs.flatMap((spec) => (spec.id ? [spec.id] : []));
  if (new Set(ids).size !== ids.length)
    throw new Error("Give each element in one call a different id.");
  const batch = new Set(ids);
  for (const spec of specs)
    for (const child of spec.children ?? [])
      if (!batch.has(child))
        throw new Error(`Frame children must be ids from the same call (${child}).`);

  // The converter only binds arrows within its batch, so existing elements an
  // arrow connects to join it as stand-ins with the same geometry.
  const standIns = new Map<string, ExcalidrawElement>();
  for (const spec of specs)
    for (const ref of [spec.start, spec.end]) {
      if (!ref || batch.has(ref) || standIns.has(ref)) continue;
      let target = draft.need(ref);
      if (isBoundToContainer(target)) target = draft.need(target.containerId);
      if (!isBindableElement(target))
        throw new Error(`Arrows can't connect to the ${target.type} ${ref}.`);
      standIns.set(ref, target);
    }
  const remap = new Map<string, string>();
  for (const spec of specs) {
    for (const key of ["start", "end"] as const) {
      const ref = spec[key];
      const target = ref && standIns.get(ref);
      if (target && target.id !== ref) remap.set(ref, target.id);
    }
  }
  const skeletons: ExcalidrawElementSkeleton[] = [
    ...[...standIns.values()]
      .filter((target, index, all) => all.indexOf(target) === index)
      .map(
        (target) =>
          ({
            type: ["rectangle", "ellipse", "diamond"].includes(target.type)
              ? target.type
              : "rectangle",
            id: target.id,
            x: target.x,
            y: target.y,
            width: target.width,
            height: target.height,
            angle: target.angle,
          }) as ExcalidrawElementSkeleton,
      ),
    ...specs.map((spec) =>
      skeletonOf({
        ...spec,
        start: spec.start && (remap.get(spec.start) ?? spec.start),
        end: spec.end && (remap.get(spec.end) ?? spec.end),
      }),
    ),
  ];
  const standInCount = skeletons.length - specs.length;
  const converted = convertToExcalidrawElements(skeletons, {
    regenerateIds: true,
  });
  // The converter keeps input order: stand-ins first, then one per spec.
  const fromStandIn = new Map<string, string>();
  for (let index = 0; index < standInCount; index++)
    fromStandIn.set(converted[index]!.id, (skeletons[index] as { id: string }).id);
  const idMap: Record<string, string> = {};
  specs.forEach((spec, index) => {
    if (spec.id) idMap[spec.id] = converted[standInCount + index]!.id;
  });

  const elementsMap = draft.map;
  const created = converted
    .filter((element) => !fromStandIn.has(element.id))
    .map((element) => {
      let next: ExcalidrawElement = element;
      if (isArrowElement(element))
        for (const key of ["startBinding", "endBinding"] as const) {
          const binding = element[key];
          const realId = binding && fromStandIn.get(binding.elementId);
          if (!binding || !realId) continue;
          next = { ...next, [key]: { ...binding, elementId: realId } };
          const real = draft.need(realId);
          draft.mutate(real, {
            boundElements: [
              ...(real.boundElements ?? []),
              { id: element.id, type: "arrow" },
            ],
          });
        }
      // Markdown and math text measure themselves.
      if (isTextElement(next) && next.subtype && !next.containerId) {
        const dimensions = refreshTextDimensions(next, null, elementsMap);
        next = { ...next, ...dimensions };
      }
      if (groupId) next = { ...next, groupIds: [...next.groupIds, groupId] };
      return next;
    });
  draft.replace([...draft.scene.getElementsIncludingDeleted(), ...created]);
  const topLevel = created.filter((element) => !isBoundToContainer(element));
  return {
    created,
    result: {
      ids: idMap,
      createdIds: topLevel.map((element) => element.id),
      bounds: created.length ? boundsOf(created) : undefined,
    },
  };
}

// ------------------------------------------------------------ updating

function setText(draft: Draft, element: ExcalidrawTextElement, text: string) {
  const container = isBoundToContainer(element)
    ? draft.get(element.containerId)
    : null;
  const source = { text, originalText: text, rawText: text };
  const dimensions = refreshTextDimensions(
    { ...element, ...source },
    (container ?? null) as Parameters<typeof refreshTextDimensions>[1],
    draft.map,
    text,
  );
  draft.mutate(element, { ...source, ...dimensions });
  if (container) redrawTextBoundingBox(element, container, draft.scene);
}

function updateElement(draft: Draft, change: ElementChange) {
  const element = draft.get(change.id);
  if (!element) return "missing";
  const { id, x, y, width, height, angle, text, fontSize, locked, ...rest } = change;
  const style = defined(rest);
  const geometry =
    x !== undefined || y !== undefined || width !== undefined ||
    height !== undefined || angle !== undefined;
  if (
    element.locked &&
    locked !== false &&
    (geometry || text !== undefined || fontSize !== undefined || Object.keys(style).length)
  )
    return "locked";
  const dx = x === undefined ? 0 : x - element.x;
  const dy = y === undefined ? 0 : y - element.y;
  const updates: Record<string, unknown> = { ...style };
  if (locked !== undefined) updates.locked = locked;
  if (style.backgroundColor && style.backgroundColor !== "transparent" && !style.fillStyle)
    updates.fillStyle = "solid";
  if (dx || dy) Object.assign(updates, { x: element.x + dx, y: element.y + dy });
  if (angle !== undefined) updates.angle = radians(angle);
  if (width !== undefined || height !== undefined) {
    if (isLinearElement(element)) {
      const sx = width !== undefined && element.width ? width / element.width : 1;
      const sy = height !== undefined && element.height ? height / element.height : 1;
      updates.points = element.points.map(([px, py]) =>
        pointFrom<LocalPoint>(px * sx, py * sy),
      );
    }
    if (width !== undefined) updates.width = width;
    if (height !== undefined) updates.height = height;
  }
  draft.mutate(element, updates);

  const bound = getBoundTextElement(element, draft.map);
  if (bound) {
    if (dx || dy) draft.mutate(bound, { x: bound.x + dx, y: bound.y + dy });
    if (angle !== undefined && !isArrowElement(element))
      draft.mutate(bound, { angle: radians(angle) });
    if (style.strokeColor) draft.mutate(bound, { strokeColor: style.strokeColor });
  }
  const textTarget = isTextElement(element) ? element : bound;
  if (fontSize !== undefined) {
    if (!textTarget) throw new Error(`Element ${id} has no text to resize.`);
    draft.mutate(textTarget, { fontSize });
  }
  if (text !== undefined) {
    if (!textTarget)
      throw new Error(
        `Element ${id} has no text. Delete it and add a shape with a label instead.`,
      );
    setText(draft, textTarget, text);
  } else if (textTarget && (fontSize !== undefined || width !== undefined || height !== undefined)) {
    setText(draft, textTarget, textTarget.originalText);
  }
  if (geometry && isBindableElement(element)) updateBoundElements(element, draft.scene);
  return "updated";
}

function updateElements(draft: Draft, changes: ElementChange[]) {
  const outcome = changes.map((change) => [change.id, updateElement(draft, change)] as const);
  const pick = (state: string) =>
    outcome.filter(([, value]) => value === state).map(([id]) => id);
  return {
    updated: pick("updated").length,
    lockedSkipped: pick("locked").length ? pick("locked") : undefined,
    missing: pick("missing").length ? pick("missing") : undefined,
  };
}

function deleteElements(draft: Draft, ids: string[]) {
  const deleted: ExcalidrawElement[] = [];
  let lockedSkipped = 0;
  for (const id of ids) {
    const element = draft.get(id);
    if (!element) continue;
    if (element.locked) {
      lockedSkipped++;
      continue;
    }
    const bound = getBoundTextElement(element, draft.map);
    for (const target of bound ? [element, bound] : [element]) {
      draft.mutate(target, { isDeleted: true });
      deleted.push(target);
    }
    // A deleted label leaves its container's list of bound elements.
    if (isBoundToContainer(element)) {
      const container = draft.get(element.containerId);
      if (container)
        draft.mutate(container, {
          boundElements: container.boundElements?.filter((item) => item.id !== id) ?? null,
        });
    }
  }
  fixBindingsAfterDeletion(draft.live, deleted);
  return {
    deleted: deleted.filter((element) => !isBoundToContainer(element)).length,
    lockedSkipped: lockedSkipped || undefined,
  };
}

// ----------------------------------------------------------- arranging

/** The chosen elements, widened to whole groups, with their labels. */
function selectionOf(draft: Draft, ids: string[]) {
  const picked = new Map<string, ExcalidrawElement>();
  const groups = new Set<string>();
  for (const id of ids) {
    let element = draft.need(id);
    if (isBoundToContainer(element)) element = draft.need(element.containerId);
    picked.set(element.id, element);
    const outer = element.groupIds.at(-1);
    if (outer) groups.add(outer);
  }
  for (const element of draft.live)
    if (element.groupIds.some((group) => groups.has(group)) && !isBoundToContainer(element))
      picked.set(element.id, element);
  const selected = [...picked.values()];
  const withLabels = selected.flatMap((element) => {
    const bound = getBoundTextElement(element, draft.map);
    return bound ? [element, bound] : [element];
  });
  const appState = {
    ...draft.api.getAppState(),
    selectedElementIds: Object.fromEntries(
      withLabels.map((element) => [element.id, true as const]),
    ),
    selectedGroupIds: Object.fromEntries([...groups].map((group) => [group, true])),
    editingGroupId: null,
  } as AppState;
  return { selected, withLabels, groups, appState };
}

function arrange(
  draft: Draft,
  { ids, action, dx, dy }: ToolArgs["arrange_elements"],
) {
  const { selected, withLabels, groups, appState } = selectionOf(draft, ids);
  const all = () => draft.scene.getElementsIncludingDeleted();
  const align = (position: "start" | "center" | "end", axis: "x" | "y") => {
    if (selected.length < 2) throw new Error("Choose at least two elements to align.");
    alignElements(selected, { position, axis }, draft.scene, appState);
  };
  const distribute = (axis: "x" | "y") => {
    if (selected.length < 3) throw new Error("Choose at least three elements to distribute.");
    distributeElements(selected, draft.map, { space: "between", axis }, appState, draft.scene);
  };
  switch (action) {
    case "align_left":
      align("start", "x");
      break;
    case "align_center":
      align("center", "x");
      break;
    case "align_right":
      align("end", "x");
      break;
    case "align_top":
      align("start", "y");
      break;
    case "align_middle":
      align("center", "y");
      break;
    case "align_bottom":
      align("end", "y");
      break;
    case "distribute_horizontally":
      distribute("x");
      break;
    case "distribute_vertically":
      distribute("y");
      break;
    case "move": {
      for (const element of withLabels)
        draft.mutate(element, { x: element.x + (dx ?? 0), y: element.y + (dy ?? 0) });
      for (const element of selected)
        if (isBindableElement(element))
          updateBoundElements(element, draft.scene, { simultaneouslyUpdated: withLabels });
      break;
    }
    case "group": {
      if (selected.length < 2) throw new Error("Choose at least two elements to group.");
      const groupId = randomId();
      for (const element of withLabels)
        draft.mutate(element, { groupIds: [...element.groupIds, groupId] });
      return { groupId };
    }
    case "ungroup": {
      if (!groups.size) throw new Error("Those elements are not in a group.");
      for (const element of draft.live)
        if (element.groupIds.some((group) => groups.has(group)))
          draft.mutate(element, {
            groupIds: element.groupIds.filter((group) => !groups.has(group)),
          });
      break;
    }
    case "bring_forward":
      draft.replace(moveOneRight(all(), appState, draft.scene));
      break;
    case "send_backward":
      draft.replace(moveOneLeft(all(), appState, draft.scene));
      break;
    case "bring_to_front":
      draft.replace(moveAllRight(all(), appState));
      break;
    case "send_to_back":
      draft.replace(moveAllLeft(all(), appState));
      break;
    case "duplicate": {
      const box = boundsOf(selected);
      const offsetX = dx ?? box.width + 40;
      const offsetY = dy ?? 0;
      const { elementsWithDuplicates, origIdToDuplicateId } = duplicateElements({
        type: "in-place",
        elements: all(),
        idsOfElementsToDuplicate: arrayToMap(withLabels),
        appState,
        randomizeSeed: true,
        overrides: ({ origElement }) => ({
          x: origElement.x + offsetX,
          y: origElement.y + offsetY,
        }),
      });
      draft.replace(elementsWithDuplicates);
      return {
        copies: Object.fromEntries(
          selected.map((element) => [element.id, origIdToDuplicateId.get(element.id)]),
        ),
      };
    }
  }
  return { arranged: selected.length };
}

// ------------------------------------------------------------- diagrams

/** Places converted elements with their top-left at `at`. */
function placeAt(elements: ExcalidrawElement[], at: { x: number; y: number }) {
  const box = boundsOf(elements);
  const dx = at.x - box.x;
  const dy = at.y - box.y;
  return elements.map((element) => ({ ...element, x: element.x + dx, y: element.y + dy }));
}

async function insertMermaid(
  draft: Draft,
  definition: string,
  at: { x?: number; y?: number },
) {
  const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
  let parsed;
  try {
    parsed = await parseMermaidToExcalidraw(definition);
  } catch {
    try {
      parsed = await parseMermaidToExcalidraw(definition.replace(/"/g, "'"));
    } catch (error) {
      throw new Error(
        `Mermaid could not parse that diagram: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  const skeletons = parsed.elements as ExcalidrawElementSkeleton[];
  const converted = convertToExcalidrawElements(skeletons, { regenerateIds: true });
  // Mermaid node ids map to the first converted elements, in order.
  const nodes: Record<string, string> = {};
  skeletons.forEach((skeleton, index) => {
    if (skeleton.id && converted[index] && skeleton.type !== "arrow")
      nodes[skeleton.id] = converted[index]!.id;
  });
  if (parsed.files) draft.api.addFiles(Object.values(parsed.files) as BinaryFileData[]);
  const spot = freeSpot(draft);
  const placed = placeAt(converted, { x: at.x ?? spot.x, y: at.y ?? spot.y });
  draft.replace([...draft.scene.getElementsIncludingDeleted(), ...placed]);
  return {
    created: placed,
    result: {
      nodes,
      createdIds: placed.filter((element) => !isBoundToContainer(element)).map((element) => element.id),
      bounds: boundsOf(placed),
      renderedAsImage: placed.some((element) => element.type === "image") || undefined,
    },
  };
}

const mermaidText = (value: string) =>
  `"${value.replace(/"/g, "#quot;").replace(/\n/g, "<br>")}"`;

/** A flowchart in Mermaid syntax from nodes and edges. */
function flowchart({ direction = "down", nodes, edges }: ToolArgs["create_diagram"]) {
  const key = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
  const ref = (id: string) => {
    const value = key.get(id);
    if (!value) throw new Error(`Edge refers to unknown node ${id}.`);
    return value;
  };
  const shape = (node: (typeof nodes)[number]) => {
    const label = mermaidText(node.label ?? node.id);
    switch (node.shape) {
      case "rounded":
        return `(${label})`;
      case "diamond":
        return `{${label}}`;
      case "circle":
        return `((${label}))`;
      case "stadium":
        return `([${label}])`;
      case "database":
        return `[(${label})]`;
      default:
        return `[${label}]`;
    }
  };
  const lines = [
    `flowchart ${{ down: "TD", up: "BT", right: "LR", left: "RL" }[direction]}`,
  ];
  // Groups are drawn as boxes afterwards: the converter turns Mermaid
  // subgraphs into a flat image instead of shapes.
  for (const node of nodes) lines.push(`  ${ref(node.id)}${shape(node)}`);
  for (const edge of edges) {
    const arrow = edge.dashed ? "-.->" : edge.thick ? "==>" : "-->";
    const label = edge.label ? `|${mermaidText(edge.label.replace(/\|/g, "/"))}|` : "";
    lines.push(`  ${ref(edge.from)} ${arrow}${label} ${ref(edge.to)}`);
  }
  for (const node of nodes)
    if (node.color || node.strokeColor)
      lines.push(
        `  style ${ref(node.id)} ${[
          node.color && `fill:${node.color}`,
          node.strokeColor && `stroke:${node.strokeColor}`,
        ]
          .filter(Boolean)
          .join(",")}`,
      );
  return { definition: lines.join("\n"), key };
}

// -------------------------------------------------------- tables, charts

function tableSpecs({
  columns,
  rows,
  x,
  y,
  columnWidth,
  rowHeight = 40,
  headerColor = "#e9ecef",
  zebra = true,
  fontSize = 16,
}: ToolArgs["create_table"] & { x: number; y: number }): ElementSpec[] {
  const widths = columns.map((column, index) =>
    columnWidth ??
    Math.min(
      320,
      Math.max(
        80,
        ...[column, ...rows.map((row) => row[index] ?? "")].map(
          (cell) => Math.max(...cell.split("\n").map((line) => line.length)) * fontSize * 0.6 + 28,
        ),
      ),
    ),
  );
  const specs: ElementSpec[] = [];
  [columns, ...rows].forEach((row, rowIndex) => {
    let left = x;
    columns.forEach((_, columnIndex) => {
      const cell = row[columnIndex] ?? "";
      const lines = Math.max(1, cell.split("\n").length);
      specs.push({
        type: "rectangle",
        x: left,
        y: y + rowIndex * rowHeight,
        width: widths[columnIndex]!,
        height: Math.max(rowHeight, lines * fontSize * 1.4 + 12),
        label: cell || " ",
        fontSize,
        roughness: 0,
        strokeColor: "#868e96",
        ...(rowIndex === 0
          ? { backgroundColor: headerColor }
          : zebra && rowIndex % 2 === 0
            ? { backgroundColor: "#f8f9fa" }
            : {}),
      });
      left += widths[columnIndex]!;
    });
  });
  return specs;
}

function chartSpecs(
  args: ToolArgs["create_chart"] & { x: number; y: number },
): ElementSpec[] {
  const { type, labels, x, y, title, width = 520, height = 320 } = args;
  const series = args.series.map((entry, index) => ({
    ...entry,
    color: entry.color ?? palette[index % palette.length]!,
  }));
  const format = (value: number) =>
    args.valueFormat ? args.valueFormat.replace("{value}", String(value)) : String(value);
  const specs: ElementSpec[] = [];
  const text = (value: string, tx: number, ty: number, size = 14, align?: "left" | "center" | "right") =>
    specs.push({ type: "text", text: value, x: tx, y: ty, fontSize: size, textAlign: align, strokeColor: "#495057" });
  const top = title ? y + 40 : y;
  if (title) text(title, x, y, 22);

  if (type === "pie") {
    const values = series[0]?.values ?? [];
    const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
    if (!total) throw new Error("A pie chart needs positive values.");
    const radius = Math.min(width, height) / 2;
    const cx = x + radius;
    const cy = top + radius;
    let start = -Math.PI / 2;
    values.forEach((value, index) => {
      const sweep = (Math.max(0, value) / total) * Math.PI * 2;
      const steps = Math.max(2, Math.ceil(sweep / 0.12));
      const points: [number, number][] = [[0, 0]];
      for (let step = 0; step <= steps; step++) {
        const angle = start + (sweep * step) / steps;
        points.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
      }
      points.push([0, 0]);
      const color = series[0]?.colors?.[index] ?? palette[index % palette.length]!;
      specs.push({
        type: "line",
        x: cx,
        y: cy,
        points,
        backgroundColor: color,
        strokeColor: "#ffffff",
        strokeWidth: 2,
        roughness: 0,
      });
      const middle = start + sweep / 2;
      const percent = Math.round((Math.max(0, value) / total) * 100);
      text(
        `${labels[index] ?? ""} ${format(value)} (${percent}%)`.trim(),
        cx + (radius + 16) * Math.cos(middle) - (Math.cos(middle) < 0 ? 120 : 0),
        cy + (radius + 16) * Math.sin(middle) - 8,
        14,
        Math.cos(middle) < 0 ? "right" : "left",
      );
      start += sweep;
    });
    return specs;
  }

  const all = series.flatMap((entry) => entry.values);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const horizontal = type === "bar";
  const plotLeft = x + (horizontal ? 110 : 50);
  const plotWidth = width - (horizontal ? 110 : 50);
  const plotHeight = height - 40;
  const valueAt = (value: number) =>
    horizontal
      ? plotLeft + ((value - min) / span) * plotWidth
      : top + plotHeight - ((value - min) / span) * plotHeight;
  const zero = valueAt(0);
  // Axes.
  specs.push(
    horizontal
      ? { type: "line", x: zero, y: top, points: [[0, 0], [0, plotHeight]], strokeColor: "#868e96", roughness: 0 }
      : { type: "line", x: plotLeft, y: zero, points: [[0, 0], [plotWidth, 0]], strokeColor: "#868e96", roughness: 0 },
  );
  const slot = (horizontal ? plotHeight : plotWidth) / Math.max(1, labels.length);

  if (type === "line") {
    series.forEach((entry) => {
      const points = entry.values.map(
        (value, index) => [slot * (index + 0.5), valueAt(value) - top] as [number, number],
      );
      if (points.length > 1)
        specs.push({ type: "line", x: plotLeft, y: top, points, strokeColor: entry.color, strokeWidth: 2, roughness: 0 });
      points.forEach(([px, py], index) => {
        specs.push({ type: "ellipse", x: plotLeft + px - 5, y: top + py - 5, width: 10, height: 10, backgroundColor: entry.color, strokeColor: entry.color, roughness: 0 });
        if (series.length === 1) text(format(entry.values[index]!), plotLeft + px - 20, top + py - 26, 13, "center");
      });
    });
  } else {
    const bar = (slot * 0.7) / series.length;
    series.forEach((entry, seriesIndex) =>
      entry.values.forEach((value, index) => {
        const offset = slot * index + slot * 0.15 + bar * seriesIndex;
        const end = valueAt(value);
        const highlighted = args.highlight?.includes(labels[index] ?? "");
        const color = highlighted ? "#fa5252" : entry.color;
        if (horizontal) {
          specs.push({ type: "rectangle", x: Math.min(zero, end), y: top + offset, width: Math.max(1, Math.abs(end - zero)), height: bar, backgroundColor: color, strokeColor: color, roughness: 0 });
          text(format(value), Math.max(zero, end) + 6, top + offset + bar / 2 - 9, 13);
        } else {
          specs.push({ type: "rectangle", x: plotLeft + offset, y: Math.min(zero, end), width: bar, height: Math.max(1, Math.abs(end - zero)), backgroundColor: color, strokeColor: color, roughness: 0 });
          text(format(value), plotLeft + offset, Math.min(zero, end) - 22, 13);
        }
      }),
    );
  }
  labels.forEach((label, index) =>
    horizontal
      ? text(label, x, top + slot * (index + 0.5) - 9, 14)
      : text(label, plotLeft + slot * index + 4, top + plotHeight + 10, 14),
  );
  if (series.length > 1)
    series.forEach((entry, index) => {
      const ly = top + plotHeight + 40 + index * 24;
      specs.push({ type: "rectangle", x, y: ly, width: 14, height: 14, backgroundColor: entry.color, strokeColor: entry.color, roughness: 0 });
      text(entry.name ?? `Series ${index + 1}`, x + 22, ly - 2, 14);
    });
  return specs;
}

// ---------------------------------------------------------- inspecting

const labelOf = (element: ExcalidrawElement, map: ElementsMap) => {
  const bound = getBoundTextElement(element, map);
  const value = bound ? bound.originalText : isTextElement(element) ? element.originalText : "";
  return value ? value.slice(0, 200) : undefined;
};

function describe(api: API, offset = 0) {
  const elements = api.getSceneElements();
  const map = api.getSceneElementsMapIncludingDeleted();
  const topLevel = elements.filter((element) => !isBoundToContainer(element));
  const counts: Record<string, number> = {};
  for (const element of topLevel) counts[element.type] = (counts[element.type] ?? 0) + 1;
  const name = (id: string | undefined) => {
    const element = id ? map.get(id) : undefined;
    return element ? { id: element.id, type: element.type, label: labelOf(element, map) } : null;
  };
  const connections = topLevel.flatMap((element) => (isArrowElement(element) ? [element] : [])).map((arrow) => ({
    id: arrow.id,
    from: name(arrow.startBinding?.elementId),
    to: name(arrow.endBinding?.elementId),
    label: labelOf(arrow, map),
  }));
  const groups = new Map<string, string[]>();
  for (const element of topLevel) {
    const outer = element.groupIds.at(-1);
    if (outer) groups.set(outer, [...(groups.get(outer) ?? []), element.id]);
  }
  const shapes = topLevel.filter((element) => !isArrowElement(element));
  return {
    bounds: elements.length ? boundsOf(elements) : null,
    counts,
    elements: shapes.slice(offset, offset + 200).map((element) => {
      const [x1, y1, x2, y2] = getElementBounds(element, map);
      return defined({
        id: element.id,
        type: element.type,
        label: labelOf(element, map),
        name: isFrameLikeElement(element) ? element.name ?? undefined : undefined,
        x: Math.round(x1),
        y: Math.round(y1),
        width: Math.round(x2 - x1),
        height: Math.round(y2 - y1),
        angle: element.angle ? degrees(element.angle) : undefined,
        frameId: element.frameId ?? undefined,
        group: element.groupIds.at(-1),
        locked: element.locked || undefined,
      });
    }),
    connections: connections.slice(0, 300),
    groups: Object.fromEntries(groups),
    nextOffset: shapes.length > offset + 200 ? offset + 200 : null,
  };
}

function search(api: API, query: string, types?: string[]) {
  const map = api.getSceneElementsMapIncludingDeleted();
  const needle = query.toLowerCase();
  const results = new Map<string, unknown>();
  for (const element of api.getSceneElements()) {
    const owner = isBoundToContainer(element) ? map.get(element.containerId) ?? element : element;
    if (types?.length && !types.includes(owner.type)) continue;
    const value = isTextElement(element)
      ? element.originalText
      : isFrameLikeElement(element)
        ? element.name ?? ""
        : elementText(element);
    const index = value.toLowerCase().indexOf(needle);
    if (index < 0 || results.has(owner.id)) continue;
    const [x1, y1, x2, y2] = getElementBounds(owner, map);
    results.set(owner.id, {
      id: owner.id,
      type: owner.type,
      text: value.slice(Math.max(0, index - 60), index + needle.length + 100),
      x: Math.round(x1),
      y: Math.round(y1),
      width: Math.round(x2 - x1),
      height: Math.round(y2 - y1),
    });
    if (results.size >= 50) break;
  }
  return { matches: [...results.values()] };
}

function checkLayout(api: API, ids?: string[]) {
  const map = api.getSceneElementsMapIncludingDeleted();
  const wanted = ids?.length ? new Set(ids) : undefined;
  const boxes = api
    .getSceneElements()
    .filter(
      (element) =>
        !isBoundToContainer(element) &&
        !isLinearElement(element) &&
        !isFrameLikeElement(element) &&
        element.type !== "freedraw",
    )
    .map((element) => ({ element, box: getElementBounds(element, map) }));
  const overlaps: unknown[] = [];
  const area = ([x1, y1, x2, y2]: readonly number[]) => Math.max(0, x2! - x1!) * Math.max(0, y2! - y1!);
  for (let i = 0; i < boxes.length && overlaps.length < 50; i++)
    for (let j = i + 1; j < boxes.length && overlaps.length < 50; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (wanted && !wanted.has(a.element.id) && !wanted.has(b.element.id)) continue;
      const shared = a.element.groupIds.some((group) => b.element.groupIds.includes(group));
      if (shared) continue;
      const overlap = area([
        Math.max(a.box[0], b.box[0]),
        Math.max(a.box[1], b.box[1]),
        Math.min(a.box[2], b.box[2]),
        Math.min(a.box[3], b.box[3]),
      ]);
      const smaller = Math.min(area(a.box), area(b.box));
      // Full containment is usually deliberate (a shape behind its contents).
      if (!overlap || overlap >= smaller * 0.98 || overlap < smaller * 0.02) continue;
      overlaps.push({
        a: { id: a.element.id, type: a.element.type, label: labelOf(a.element, map) },
        b: { id: b.element.id, type: b.element.type, label: labelOf(b.element, map) },
        overlapPercent: Math.round((overlap / smaller) * 100),
      });
    }
  const clipped = api
    .getSceneElements()
    .filter((element) => element.frameId && (!wanted || wanted.has(element.id)))
    .flatMap((element) => {
      const frame = map.get(element.frameId!);
      if (!frame) return [];
      const [x1, y1, x2, y2] = getElementBounds(element, map);
      const [fx1, fy1, fx2, fy2] = getElementBounds(frame, map);
      return x1 < fx1 || y1 < fy1 || x2 > fx2 || y2 > fy2
        ? [{ id: element.id, frameId: frame.id, label: labelOf(element, map) }]
        : [];
    })
    .slice(0, 50);
  const unconnected = api
    .getSceneElements()
    .flatMap((element) => (isArrowElement(element) ? [element] : []))
    .filter((arrow) => (!wanted || wanted.has(arrow.id)) && (!arrow.startBinding || !arrow.endBinding))
    .map((arrow) => arrow.id)
    .slice(0, 50);
  return {
    ok: !overlaps.length && !clipped.length,
    overlaps,
    clippedByFrame: clipped,
    arrowsWithFreeEnds: unconnected.length ? unconnected : undefined,
  };
}

async function screenshot(api: API, ids?: string[], maxSize = 1400) {
  let elements: readonly NonDeletedExcalidrawElement[] = api.getSceneElements();
  if (ids?.length) {
    const wanted = new Set(ids);
    for (const element of elements)
      if (wanted.has(element.id) && isFrameLikeElement(element))
        for (const child of elements) if (child.frameId === element.id) wanted.add(child.id);
    elements = elements.filter(
      (element) =>
        wanted.has(element.id) ||
        (isBoundToContainer(element) && wanted.has(element.containerId)),
    );
  }
  if (!elements.length) throw new Error("There is nothing on the canvas to capture.");
  const blob = await exportToBlob({
    elements,
    files: api.getFiles(),
    appState: {
      exportBackground: true,
      viewBackgroundColor: api.getAppState().viewBackgroundColor,
      exportWithDarkMode: false,
    },
    mimeType: "image/png",
    exportPadding: 24,
    getDimensions: (width, height) => {
      const scale = Math.min(2, maxSize / Math.max(width, height, 1));
      return { width: width * scale, height: height * scale, scale };
    },
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return {
    __image: { data: btoa(binary), mimeType: "image/png" },
    elements: elements.filter((element) => !isBoundToContainer(element)).length,
    bounds: boundsOf(elements),
  };
}

// ------------------------------------------------------------ public API

type Snapshot = { at: number; elements: ExcalidrawElement[] };

/** Canvas tool implementations, given the live canvas of the target note. */
export function createCanvasTools() {
  const snapshots = new Map<string, Map<string, Snapshot>>();

  const added = (api: API, created: readonly ExcalidrawElement[]) => {
    reveal(api, created);
  };

  return {
    addElements(api: API, specs: ElementSpec[]) {
      const draft = new Draft(api);
      const { created, result } = buildElements(draft, specs);
      draft.commit();
      added(api, created);
      return result;
    },
    updateElements(api: API, changes: ElementChange[]) {
      const draft = new Draft(api);
      const result = updateElements(draft, changes);
      draft.commit();
      return result;
    },
    deleteElements(api: API, ids: string[]) {
      const draft = new Draft(api);
      const result = deleteElements(draft, ids);
      draft.commit();
      return result;
    },
    editCanvas(api: API, { delete: remove, update, add }: ToolArgs["edit_canvas"]) {
      const draft = new Draft(api);
      const deleted = remove?.length ? deleteElements(draft, remove) : undefined;
      const updated = update?.length ? updateElements(draft, update) : undefined;
      const built = add?.length ? buildElements(draft, add) : undefined;
      draft.commit();
      if (built) added(api, built.created);
      return defined({ deleted, updated, added: built?.result });
    },
    arrange(api: API, args: ToolArgs["arrange_elements"]) {
      const draft = new Draft(api);
      const result = arrange(draft, args);
      draft.commit();
      return result;
    },
    async mermaid(api: API, definition: string, at: { x?: number; y?: number }) {
      const draft = new Draft(api);
      const { created, result } = await insertMermaid(draft, definition, at);
      draft.commit();
      added(api, created);
      return result;
    },
    async diagram(api: API, args: ToolArgs["create_diagram"]) {
      const { definition, key } = flowchart(args);
      const draft = new Draft(api);
      const { created, result } = await insertMermaid(draft, definition, args);
      const nodes: Record<string, string> = Object.fromEntries(
        [...key].flatMap(([id, mermaidId]) =>
          result.nodes[mermaidId] ? [[id, result.nodes[mermaidId]]] : [],
        ),
      );
      // A dashed, titled box behind the nodes of each group.
      const members = new Map<string, ExcalidrawElement[]>();
      for (const node of args.nodes) {
        const element = node.group && nodes[node.id] && draft.get(nodes[node.id]!);
        if (element)
          members.set(node.group!, [...(members.get(node.group!) ?? []), element]);
      }
      const boxes: ExcalidrawElement[] = [];
      const groupIds: Record<string, string> = {};
      for (const [name, elements] of members) {
        const box = boundsOf(elements);
        const built = buildElements(draft, [
          {
            id: "box",
            type: "rectangle",
            x: box.x - 24,
            y: box.y - 48,
            width: box.width + 48,
            height: box.height + 72,
            strokeStyle: "dashed",
            strokeColor: "#868e96",
            roughness: 0,
            rounded: true,
          },
          { type: "text", text: name, x: box.x - 12, y: box.y - 40, fontSize: 16, strokeColor: "#495057" },
        ]);
        groupIds[name] = built.result.ids.box!;
        boxes.push(...built.created);
      }
      if (boxes.length) {
        // Behind the nodes, so the box never covers them.
        const ids = new Set(boxes.map((element) => element.id));
        const all = draft.scene.getElementsIncludingDeleted();
        const ordered = [...boxes, ...all.filter((element) => !ids.has(element.id))];
        draft.replace(syncMovedIndices(ordered, arrayToMap(boxes)));
      }
      draft.commit();
      added(api, [...created, ...boxes]);
      return {
        ...result,
        nodes,
        ...(boxes.length && { groupBoxes: groupIds, bounds: boundsOf([...created, ...boxes]) }),
        mermaid: definition,
      };
    },
    table(api: API, args: ToolArgs["create_table"]) {
      const draft = new Draft(api);
      const spot = freeSpot(draft);
      const specs = tableSpecs({ ...args, x: args.x ?? spot.x, y: args.y ?? spot.y });
      const groupId = randomId();
      const { created, result } = buildElements(draft, specs, groupId);
      draft.commit();
      added(api, created);
      return { groupId, cells: result.createdIds, bounds: result.bounds };
    },
    chart(api: API, args: ToolArgs["create_chart"]) {
      const draft = new Draft(api);
      const spot = freeSpot(draft);
      const specs = chartSpecs({ ...args, x: args.x ?? spot.x, y: args.y ?? spot.y });
      const groupId = randomId();
      const { created, result } = buildElements(draft, specs, groupId);
      draft.commit();
      added(api, created);
      return { groupId, bounds: result.bounds };
    },
    screenshot,
    describe,
    search,
    checkLayout,
    snapshot(api: API, noteId: string, { action, name }: ToolArgs["canvas_snapshot"]) {
      const saved = snapshots.get(noteId) ?? new Map<string, Snapshot>();
      snapshots.set(noteId, saved);
      if (action === "list")
        return {
          snapshots: [...saved].map(([key, value]) => ({
            name: key,
            at: new Date(value.at).toISOString(),
            elements: value.elements.filter((element) => !element.isDeleted).length,
          })),
        };
      if (!name) throw new Error("Name the snapshot.");
      if (action === "save") {
        saved.delete(name);
        saved.set(name, { at: Date.now(), elements: structuredClone(api.getSceneElementsIncludingDeleted()) as ExcalidrawElement[] });
        while (saved.size > 10) saved.delete(saved.keys().next().value!);
        return { saved: name };
      }
      const snapshot = saved.get(name);
      if (!snapshot) throw new Error(`No snapshot named “${name}”. Snapshots last until the app restarts.`);
      const current = api.getSceneElementsIncludingDeleted();
      const versions = new Map(current.map((element) => [element.id, element.version]));
      const kept = new Set(snapshot.elements.map((element) => element.id));
      // Newer versions than the current scene, so undo history records the restore.
      const bump = <T extends ExcalidrawElement>(element: T, change: Partial<T> = {}) => ({
        ...element,
        ...change,
        version: Math.max(element.version, versions.get(element.id) ?? 0) + 1,
        versionNonce: Math.floor(Math.random() * 2 ** 31),
      });
      api.updateScene({
        elements: [
          ...snapshot.elements.map((element) => bump(element)),
          ...current.filter((element) => !kept.has(element.id)).map((element) => bump(element, { isDeleted: true })),
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { restored: name };
    },
  };
}
