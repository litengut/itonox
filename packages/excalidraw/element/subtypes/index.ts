/**
 * Full subtype framework for @excalidraw/excalidraw.
 *
 * This module provides registration, action predicates, hooks, and
 * re-render logic for the subtype system. It depends on the minimal
 * dispatch registry in @excalidraw/element (subtypes.ts) and extends
 * it with actions, i18n, shortcuts, and React integration.
 *
 * Ported from excalidraw-math-fork (Daniel J. Geiger) with adaptations
 * for the excalidraw-zsviczian codebase.
 */

import { useEffect } from "react";

import {
  getNonDeletedElements,
  getSelectedElements,
  isTextElement,
  hasBoundTextElement,
  getBoundTextElement,
  getContainerElement,
  redrawTextBoundingBox,
  isValidSubtype,
  getSubtypeMethods,
  addSubtypeMethods,
  addSubtypeParent,
  ShapeCache,
} from "@excalidraw/element";

import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

import type { Subtype, SubtypeMethods } from "@excalidraw/element";

import type {
  AppState,
  ExcalidrawImperativeAPI,
  ToolType,
} from "../../types";

import type { LangLdr } from "../../i18n";
import { registerCustomLangData } from "../../i18n";

import type {
  Action,
  ActionName,
  CustomActionName,
} from "../../actions/types";
import { makeCustomActionName } from "../../actions/types";
import { registerCustomShortcuts } from "../../actions/shortcuts";
import { register } from "../../actions/register";

import { Scene } from "@excalidraw/element/Scene";

// ---------------------------------------------------------------------------
// Module-level state — dynamically extended when subtypes register
// ---------------------------------------------------------------------------

let subtypeNames: readonly Subtype[] = [];
let parentTypeMap: readonly {
  subtype: Subtype;
  parentType: ExcalidrawElement["type"];
}[] = [];
let subtypeActionMap: readonly {
  subtype: Subtype;
  actions: readonly ActionName[];
}[] = [];
let disabledActionMap: readonly {
  subtype: Subtype;
  actions: readonly DisabledActionName[];
}[] = [];
let alwaysEnabledMap: readonly {
  subtype: Subtype;
  actions: readonly SubtypeActionName[];
}[] = [];

// ---------------------------------------------------------------------------
// SubtypeRecord — the descriptor for a subtype registration
// ---------------------------------------------------------------------------

export type SubtypeRecord = Readonly<{
  subtype: Subtype;
  parents: readonly (ExcalidrawElement["type"] & ToolType)[];
  actionNames?: readonly SubtypeActionName[];
  disabledNames?: readonly DisabledActionName[];
  shortcutMap?: Record<string, string[]>;
  alwaysEnabledNames?: readonly SubtypeActionName[];
}>;

// ---------------------------------------------------------------------------
// Subtype name helpers
// ---------------------------------------------------------------------------

export const getSubtypeNames = (): readonly Subtype[] => {
  return subtypeNames;
};

const isSubtypeName = (s: any): s is Subtype => subtypeNames.includes(s);

// ---------------------------------------------------------------------------
// Subtype action helpers
// ---------------------------------------------------------------------------

type SubtypeActionName = string;
type DisabledActionName = ActionName;

const isSubtypeActionName = (s: any): s is SubtypeActionName =>
  subtypeActionMap.some((val) => val.actions.includes(s));

const isDisabledActionName = (s: any): s is DisabledActionName =>
  disabledActionMap.some((val) => val.actions.includes(s));

const addSubtypeAction = (action: Action) => {
  if (isSubtypeActionName(action.name) || isSubtypeName(action.name)) {
    register(action);
  }
};

/**
 * Returns true if the `actionName` is one of the subtype actions
 * for `subtype` (when `isAdded` is true) or one of the standard
 * actions disabled by `subtype` (when `isAdded` is false).
 */
const isForSubtype = (
  subtype: ExcalidrawElement["subtype"],
  actionName: ActionName,
  isAdded: boolean,
) => {
  const actions = isAdded ? subtypeActionMap : disabledActionMap;
  const map = actions.find((value) => value.subtype === subtype);
  if (map) {
    return map.actions.includes(actionName);
  }
  return false;
};

// Used for context menus in the shape chooser
export const hasAlwaysEnabledActions = (s: any): boolean => {
  if (!isSubtypeName(s)) {
    return false;
  }
  return alwaysEnabledMap.some((value) => value.subtype === s);
};

// ---------------------------------------------------------------------------
// Action predicate function type
// ---------------------------------------------------------------------------

export type ActionPredicateFn = (
  action: Action,
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  app: any,
) => boolean;

/**
 * Returns true if the action is a subtype-added action (but NOT a
 * subtype-name action like the toggle).
 */
export const isSubtypeAction: ActionPredicateFn = function (action) {
  return isSubtypeActionName(action.name) && !isSubtypeName(action.name);
};

/**
 * The master action predicate for the subtype system.
 *
 * This controls which actions are visible/enabled based on the selected
 * elements' subtypes and the current `activeSubtypes` in AppState.
 */
export const subtypeActionPredicate: ActionPredicateFn = function (
  action,
  elements,
  appState,
  app,
) {
  // Always enable subtype-toggle actions. Also let through standard
  // actions that no subtype has disabled.
  if (
    isSubtypeName(action.name) ||
    (!isSubtypeActionName(action.name) && !isDisabledActionName(action.name))
  ) {
    return true;
  }

  const selectedElements = getSelectedElements(
    getNonDeletedElements(elements),
    appState,
  );
  const chosen = appState.editingTextElement
    ? [appState.editingTextElement, ...selectedElements]
    : selectedElements;

  // Handle actions added by subtypes
  if (isSubtypeActionName(action.name)) {
    return (
      chosen.some((el) => {
        const e = hasBoundTextElement(el)
          ? getBoundTextElement(
              el,
              app.scene.getElementsMapIncludingDeleted(),
            )!
          : el;
        return isForSubtype(e.subtype, action.name, true);
      }) ||
      // Or has any active subtype enabled this actionName?
      (appState.activeSubtypes !== undefined &&
        appState.activeSubtypes?.some((subtype: Subtype) => {
          if (!isValidSubtype(subtype, appState.activeTool.type as ExcalidrawElement["type"])) {
            return false;
          }
          return isForSubtype(subtype, action.name, true);
        })) ||
      alwaysEnabledMap.some((value) => {
        return value.actions.includes(action.name);
      })
    );
  }

  // Handle standard actions disabled by subtypes
  if (isDisabledActionName(action.name)) {
    return (
      // Has every element NOT disabled this action?
      (chosen.every((el) => {
        const e = hasBoundTextElement(el)
          ? getBoundTextElement(
              el,
              app.scene.getElementsMapIncludingDeleted(),
            )!
          : el;
        return !isForSubtype(e.subtype, action.name, false);
      }) &&
        // And has every active subtype NOT disabled this action?
        (appState.activeSubtypes === undefined ||
          appState.activeSubtypes?.every((subtype: Subtype) => {
            if (!isValidSubtype(subtype, appState.activeTool.type as ExcalidrawElement["type"])) {
              return true;
            }
            return !isForSubtype(subtype, action.name, false);
          }))) ||
      // Or can we find an element without a valid subtype which would
      // disable this action if it had a valid subtype?
      chosen.some((el) => {
        const e = hasBoundTextElement(el)
          ? getBoundTextElement(
              el,
              app.scene.getElementsMapIncludingDeleted(),
            )!
          : el;
        return parentTypeMap.some(
          (value) =>
            value.parentType === e.type &&
            !isValidSubtype(e.subtype, e.type) &&
            isForSubtype(value.subtype, action.name, false),
        );
      }) ||
      chosen.some((el) => {
        const e = hasBoundTextElement(el)
          ? getBoundTextElement(
              el,
              app.scene.getElementsMapIncludingDeleted(),
            )!
          : el;
        return (
          isForSubtype(e.subtype, action.name, false) &&
          chosen.some((el2) => {
            const e2 = hasBoundTextElement(el2)
              ? getBoundTextElement(
                  el2,
                  app.scene.getElementsMapIncludingDeleted(),
                )!
              : el2;
            return (
              parentTypeMap
                .filter((val) => val.subtype === e.subtype)
                .some((val) => val.parentType === e2.type) &&
              !isForSubtype(e2.subtype, action.name, false)
            );
          })
        );
      })
    );
  }

  // Shouldn't happen
  return true;
};

// ---------------------------------------------------------------------------
// Collision detection
// ---------------------------------------------------------------------------

/**
 * Returns true if any parent types of `subtype` overlap with those
 * of any subtype in the array.
 */
export const subtypeCollides = (
  subtype: Subtype,
  subtypeArray: Subtype[],
) => {
  const subtypeParents = parentTypeMap
    .filter((value) => value.subtype === subtype)
    .map((value) => value.parentType);
  const subtypeArrayParents = subtypeArray.flatMap((s) =>
    parentTypeMap
      .filter((value) => value.subtype === s)
      .map((value) => value.parentType),
  );
  return subtypeParents.some((t) => subtypeArrayParents.includes(t));
};

// ---------------------------------------------------------------------------
// selectSubtype — pick the active subtype for a given element type
// ---------------------------------------------------------------------------

/**
 * For a given element type, return the active subtype and associated
 * customData (if any) from the AppState. Assumes only one subtype
 * is active for a given element type at any given time.
 */
export const selectSubtype = (
  appState: {
    activeSubtypes?: AppState["activeSubtypes"];
    customData?: AppState["customData"];
  },
  type: ExcalidrawElement["type"],
): {
  subtype?: ExcalidrawElement["subtype"];
  customData?: ExcalidrawElement["customData"];
} => {
  if (appState.activeSubtypes === undefined) {
    return {};
  }
  const subtype = appState.activeSubtypes.find((s: Subtype) =>
    isValidSubtype(s, type),
  );
  if (subtype === undefined) {
    return {};
  }
  if (
    appState.customData === undefined ||
    !(subtype in appState.customData)
  ) {
    return { subtype };
  }
  const customData = appState.customData[subtype];
  return { subtype, customData };
};

// ---------------------------------------------------------------------------
// Loaded-callback types
// ---------------------------------------------------------------------------

export type SubtypeLoadedCb = (hasSubtype: SubtypeCheckFn) => void;
export type SubtypeCheckFn = (element: ExcalidrawElement) => boolean;

// ---------------------------------------------------------------------------
// SubtypePrepFn — the function a subtype provides to set itself up
// ---------------------------------------------------------------------------

export type SubtypePrepFn = (
  addSubtypeAction: (action: Action) => void,
  addLangData: (fallbackLangData: {}, setLanguageAux: LangLdr) => void,
  onSubtypeLoaded?: SubtypeLoadedCb,
) => {
  actions: Action[];
  methods: Partial<SubtypeMethods>;
};

// ---------------------------------------------------------------------------
// prepareSubtype — main registration entry point
// ---------------------------------------------------------------------------

/**
 * The main method to set up a subtype. The optional `onSubtypeLoaded`
 * callback may be used to re-render subtyped elements after the
 * subtype has finished async loading.
 */
export const prepareSubtype = (
  record: SubtypeRecord,
  subtypePrepFn: SubtypePrepFn,
  onSubtypeLoaded?: SubtypeLoadedCb,
): { actions: readonly Action[] | null; methods: Partial<SubtypeMethods> } => {
  const map = getSubtypeMethods(record.subtype);
  if (map) {
    return { actions: null, methods: map };
  }

  // Check for undefined/null subtypes and parentTypes
  if (
    record.subtype === undefined ||
    record.subtype === "" ||
    record.parents === undefined ||
    record.parents.length === 0
  ) {
    return { actions: null, methods: {} };
  }

  // Register the types
  const subtype = record.subtype;
  subtypeNames = [...subtypeNames, subtype];
  record.parents.forEach((parentType) => {
    parentTypeMap = [...parentTypeMap, { subtype, parentType }];
    // Also register in the element-level registry for isValidSubtype
    addSubtypeParent(subtype, parentType);
  });
  if (record.actionNames) {
    subtypeActionMap = [
      ...subtypeActionMap,
      {
        subtype,
        actions: record.actionNames.map((actionName) =>
          makeCustomActionName(actionName),
        ),
      },
    ];
  }
  if (record.disabledNames) {
    disabledActionMap = [
      ...disabledActionMap,
      { subtype, actions: record.disabledNames },
    ];
  }
  if (record.alwaysEnabledNames) {
    alwaysEnabledMap = [
      ...alwaysEnabledMap,
      {
        subtype,
        actions: record.alwaysEnabledNames.map((actionName) =>
          makeCustomActionName(actionName),
        ),
      },
    ];
  }
  const customShortcutMap = record.shortcutMap;
  if (customShortcutMap) {
    const shortcutMap: Record<CustomActionName, string[]> = {};
    for (const key in customShortcutMap) {
      shortcutMap[makeCustomActionName(key)] = customShortcutMap[key];
    }
    registerCustomShortcuts(shortcutMap);
  }

  // Prepare the subtype
  const { actions, methods } = subtypePrepFn(
    addSubtypeAction,
    registerCustomLangData,
    onSubtypeLoaded,
  );

  // Register the subtype's methods
  addSubtypeMethods(record.subtype, methods);
  return { actions, methods };
};

// ---------------------------------------------------------------------------
// Async loading helpers
// ---------------------------------------------------------------------------

/**
 * Ensure all subtypes used by the given elements are loaded before
 * continuing, e.g. to render SVG previews.
 */
export const ensureSubtypesLoadedForElements = async (
  elements: readonly ExcalidrawElement[],
  callback?: () => void,
) => {
  const subtypesUsed: Subtype[] = [];
  elements.forEach((el) => {
    if (
      "subtype" in el &&
      isValidSubtype(el.subtype, el.type) &&
      !subtypesUsed.includes(el.subtype!)
    ) {
      subtypesUsed.push(el.subtype!);
    }
  });
  await ensureSubtypesLoaded(subtypesUsed, callback);
};

export const ensureSubtypesLoaded = async (
  subtypes: Subtype[],
  callback?: () => void,
) => {
  for (let i = 0; i < subtypes.length; i++) {
    const subtype = subtypes[i];
    const map = getSubtypeMethods(subtype);
    if (map?.ensureLoaded) {
      await map.ensureLoaded();
    }
  }
  if (callback) {
    callback();
  }
};

// ---------------------------------------------------------------------------
// Re-render on subtype load
// ---------------------------------------------------------------------------

/**
 * Call this method after finishing any async loading for subtypes.
 * Re-measures text elements and triggers scene re-renders.
 *
 * Adapted for zsviczian: Scene has no static `getScene` method,
 * so we accept the `scene` instance directly.
 */
export const checkRefreshOnSubtypeLoad = (
  hasSubtype: SubtypeCheckFn,
  elements: readonly ExcalidrawElement[],
  scene?: Scene,
) => {
  const elementsMap = new Map() as ElementsMap;
  for (const element of elements) {
    if (!element.isDeleted) {
      elementsMap.set(element.id, element);
    }
  }
  let refreshNeeded = false;
  getNonDeletedElements(elements).forEach((element) => {
    if (hasSubtype(element)) {
      ShapeCache.delete(element);
      if (isTextElement(element) && scene) {
        redrawTextBoundingBox(
          element,
          getContainerElement(element, elementsMap),
          scene,
        );
      }
      refreshNeeded = true;
    }
  });
  // Trigger scene update if we have a scene reference
  if (refreshNeeded && scene) {
    scene.triggerUpdate();
  }
  return refreshNeeded;
};

// ---------------------------------------------------------------------------
// React hook — useSubtype
// ---------------------------------------------------------------------------

/**
 * React hook to register a subtype via the imperative API.
 * Typically called from the host application (e.g. Obsidian plugin).
 */
export const useSubtype = (
  api: ExcalidrawImperativeAPI | null,
  record: SubtypeRecord,
  subtypePrepFn: SubtypePrepFn,
) => {
  useEffect(() => {
    if (api) {
      const prep = (api as any).addSubtype(record, subtypePrepFn);
      if (prep) {
        addSubtypeMethods(record.subtype, prep.methods);
        if (prep.actions) {
          prep.actions.forEach((action: Action) => api.registerAction(action));
        }
      }
    }
  }, [api, record, subtypePrepFn]);
};

/**
 * Imperative (non-hook) version of `useSubtype`.
 * Call this once when the ExcalidrawImperativeAPI becomes available
 * (e.g. from an `excalidrawAPI` callback) to register a subtype
 * without needing a React component lifecycle.
 */
export const initSubtype = (
  api: ExcalidrawImperativeAPI,
  record: SubtypeRecord,
  subtypePrepFn: SubtypePrepFn,
) => {
  const prep = (api as any).addSubtype(record, subtypePrepFn);
  if (prep) {
    addSubtypeMethods(record.subtype, prep.methods);
    if (prep.actions) {
      prep.actions.forEach((action: Action) => api.registerAction(action));
    }
  }
};
