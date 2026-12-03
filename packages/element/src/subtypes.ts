/**
 * Minimal subtype method dispatch registry for @excalidraw/element.
 *
 * This module provides the interceptor/hook pattern: before standard
 * operations (render, measure, wrap, clean, editor style), we call
 * `getSubtypeMethods(element.subtype)` — if a method exists for that
 * subtype, it takes over; otherwise the standard code runs.
 *
 * IMPORTANT: This file must NOT import from @excalidraw/excalidraw
 * at runtime, to avoid circular dependencies between packages.
 * The full subtype framework (actions, i18n, registration) lives
 * in @excalidraw/excalidraw and calls `addSubtypeMethods` to register
 * method implementations here.
 */

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawTextElement,
  NonDeleted,
  Theme,
} from "./types";

// ---------------------------------------------------------------------------
// Subtype validation
// ---------------------------------------------------------------------------

export type Subtype = string & { readonly __brand?: "Subtype" };

type ParentTypeEntry = {
  subtype: Subtype;
  parentType: ExcalidrawElement["type"];
};

let parentTypeMap: readonly ParentTypeEntry[] = [];

/**
 * Register a mapping from a subtype to its parent element types.
 * Called by the full framework in @excalidraw/excalidraw during
 * `prepareSubtype`.
 */
export const addSubtypeParent = (
  subtype: Subtype,
  parentType: ExcalidrawElement["type"],
) => {
  if (
    !parentTypeMap.find(
      (val) => val.subtype === subtype && val.parentType === parentType,
    )
  ) {
    parentTypeMap = [...parentTypeMap, { subtype, parentType }];
  }
};

/**
 * Returns true if `subtype` is registered as a valid subtype
 * for the given element `type`.
 */
export const isValidSubtype = (
  s: ExcalidrawElement["subtype"],
  t: ExcalidrawElement["type"],
): boolean =>
  parentTypeMap.find(
    (val) => (val.subtype as string) === s && val.parentType === t,
  ) !== undefined;

// ---------------------------------------------------------------------------
// SubtypeMethods — the hook signatures for subtype-specialized behaviour
// ---------------------------------------------------------------------------

export type SubtypeMethods = {
  /** Sanitize / transform element updates before mutation */
  clean: (
    updates: Omit<
      Partial<ExcalidrawElement>,
      "id" | "version" | "versionNonce"
    >,
  ) => Omit<Partial<ExcalidrawElement>, "id" | "version" | "versionNonce">;

  /** Custom CSS properties for the WYSIWYG text editor */
  getEditorStyle: (element: ExcalidrawTextElement) => Record<string, any>;

  /** Async loader — resolve when the subtype's resources are ready */
  ensureLoaded: (callback?: () => void) => Promise<void>;

  /** Measure text with subtype-aware logic (e.g. MathJax metrics) */
  measureText: (
    element: Pick<
      ExcalidrawTextElement,
      | "subtype"
      | "customData"
      | "fontSize"
      | "fontFamily"
      | "text"
      | "lineHeight"
    > & Partial<Pick<ExcalidrawTextElement, "width" | "autoResize">>,
    next?: {
      maxWidth?: number;
      fontSize?: number;
      text?: string;
      customData?: ExcalidrawElement["customData"];
    },
  ) => { width: number; height: number };

  /** Canvas rendering for subtyped elements */
  render: (
    element: NonDeleted<ExcalidrawElement>,
    elementsMap: ElementsMap,
    context: CanvasRenderingContext2D,
    theme?: string,
  ) => void;

  /** SVG rendering for subtyped elements */
  renderSvg: (
    svgRoot: SVGElement,
    addToRoot: (node: SVGElement, element: ExcalidrawElement) => void,
    element: NonDeleted<ExcalidrawElement>,
    elementsMap: ElementsMap,
    opt?: { offsetX?: number; offsetY?: number; theme?: Theme },
  ) => void;

  /** Wrap text with subtype-aware logic (e.g. preserving math delimiters) */
  wrapText: (
    element: Pick<
      ExcalidrawTextElement,
      | "subtype"
      | "customData"
      | "fontSize"
      | "fontFamily"
      | "originalText"
      | "lineHeight"
    >,
    containerWidth: number,
    next?: {
      fontSize?: number;
      text?: string;
      customData?: ExcalidrawElement["customData"];
    },
  ) => string;
};

// ---------------------------------------------------------------------------
// Method registry
// ---------------------------------------------------------------------------

type MethodMap = { subtype: Subtype; methods: Partial<SubtypeMethods> };
const methodMaps: MethodMap[] = [];

/**
 * Look up the registered methods for a given subtype.
 * Returns `undefined` if the subtype has no registered methods.
 */
export const getSubtypeMethods = (
  subtype: ExcalidrawElement["subtype"],
): Partial<SubtypeMethods> | undefined => {
  const map = methodMaps.find((m) => m.subtype === subtype);
  return map?.methods;
};

/**
 * Register method implementations for a subtype.
 * Called by the full framework in @excalidraw/excalidraw.
 * No-op if the subtype is already registered.
 */
export const addSubtypeMethods = (
  subtype: Subtype,
  methods: Partial<SubtypeMethods>,
) => {
  if (!methodMaps.find((m) => m.subtype === subtype)) {
    methodMaps.push({ subtype, methods });
  }
};
