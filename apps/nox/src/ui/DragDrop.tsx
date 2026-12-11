/** @jsxImportSource @solidjs/web */
import { Portal, type JSX } from "@solidjs/web";
import { createSignal, onCleanup, Show } from "solid-js";
import { tabMime } from "../sidebar/TabRow";
import { cn } from "./cn";

const [activeDragCount, setActiveDragCount] = createSignal(0);

/** True while any `Kit.Draggable` is actively being dragged. */
export const isDragActive = () => activeDragCount() > 0;

export type DragState<Item> = {
  item: Item;
  label?: string;
  x: number;
  y: number;
};

export type DragDropController<Item = unknown, Target = string> = {
  dragging: () => DragState<Item> | null;
  over: () => Target | null;
  isDragging: (item: Item) => boolean;
  isOver: (target: Target) => boolean;
  /** @internal */
  _start: (item: Item, label: string | undefined, event: PointerEvent) => void;
  /** @internal */
  _registerZone: (key: string, target: Target) => () => void;
  /** @internal */
  _onNoteDrop?: (noteId: string, target: Target) => void;
  /** @internal */
  _groupId: string;
};

let nextGroupId = 1;
let nextZoneId = 1;
const dragThresholdPx = 5;

/**
 * Pointer-based drag-and-drop controller for interactive notes (kanban boards,
 * sortable lists, tag buckets, etc.). Immune to HTML5 drag-and-drop quirks,
 * `dragleave` flicker, and CSS transforms when embedded in Excalidraw.
 */
export function createDragDrop<Item = unknown, Target = string>(options: {
  onDrop: (item: Item, target: Target) => void;
  /** Called when the user drags a note from the sidebar/tabs onto a DropZone. */
  onNoteDrop?: (noteId: string, target: Target) => void;
  canDrop?: (item: Item, target: Target) => boolean;
}): DragDropController<Item, Target> {
  const groupId = `dnd-${nextGroupId++}`;
  const zones = new Map<string, Target>();
  const [dragging, setDragging] = createSignal<DragState<Item> | null>(null);
  const [over, setOver] = createSignal<Target | null>(null);

  let stopActiveDrag: (() => void) | null = null;
  onCleanup(() => {
    stopActiveDrag?.();
  });

  function findTargetAt(clientX: number, clientY: number): Target | null {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const element of stack) {
      if (!(element instanceof HTMLElement)) continue;
      if (element.dataset.dndGroup !== groupId) continue;
      const key = element.dataset.dndZone;
      if (key && zones.has(key)) return zones.get(key)!;
    }
    return null;
  }

  function start(item: Item, label: string | undefined, downEvent: PointerEvent) {
    if (downEvent.button !== 0) return;
    const targetEl = downEvent.target;
    if (
      targetEl instanceof HTMLElement &&
      targetEl.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }

    stopActiveDrag?.();

    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    let active = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("keydown", onKeyDown, true);
      if (active) {
        active = false;
        setActiveDragCount((count) => Math.max(0, count - 1));
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
      }
      setDragging(null);
      setOver(null);
      if (stopActiveDrag === cleanup) stopActiveDrag = null;
    };

    const suppressNextClick = () => {
      const swallow = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener("click", swallow, true);
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    };

    const onMove = (event: PointerEvent) => {
      if (!active) {
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        if (dx * dx + dy * dy < dragThresholdPx * dragThresholdPx) return;
        active = true;
        setActiveDragCount((count) => count + 1);
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      }
      event.preventDefault();
      setDragging({ item, label, x: event.clientX, y: event.clientY });
      const hovered = findTargetAt(event.clientX, event.clientY);
      const allowed =
        hovered !== null &&
        (!options.canDrop || options.canDrop(item, hovered));
      setOver(() => (allowed ? hovered : null));
    };

    const onUp = (event: PointerEvent) => {
      const wasActive = active;
      const hovered = wasActive ? findTargetAt(event.clientX, event.clientY) : null;
      const allowed =
        hovered !== null &&
        (!options.canDrop || options.canDrop(item, hovered));
      cleanup();
      if (wasActive) {
        suppressNextClick();
        if (allowed && hovered !== null) options.onDrop(item, hovered);
      }
    };

    const onCancel = () => cleanup();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cleanup();
      }
    };

    stopActiveDrag = cleanup;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("keydown", onKeyDown, true);
  }

  return {
    dragging,
    over,
    isDragging: (item: Item) => {
      const current = dragging();
      return current !== null && Object.is(current.item, item);
    },
    isOver: (target: Target) => {
      const current = over();
      return current !== null && Object.is(current, target);
    },
    _start: start,
    _registerZone(key: string, target: Target) {
      zones.set(key, target);
      return () => {
        zones.delete(key);
      };
    },
    _onNoteDrop: options.onNoteDrop,
    _groupId: groupId,
  };
}

/**
 * Wraps an item so it can be dragged to any matching `Kit.DropZone`.
 * Sets `data-dragging` while active and renders a floating ghost preview.
 */
export function Draggable<Item, Target = string>(props: {
  dnd: DragDropController<Item, Target>;
  item: Item;
  label?: string;
  disabled?: boolean;
  class?: string;
  children: JSX.Element;
}) {
  const dragging = () => props.dnd.isDragging(props.item);

  return (
    <>
      <div
        class={cn(
          !props.disabled && "cursor-grab active:cursor-grabbing",
          props.class,
        )}
        data-dragging={dragging() ? "" : undefined}
        onPointerDown={(event) => {
          if (props.disabled) return;
          props.dnd._start(props.item, props.label, event);
        }}
      >
        {props.children}
      </div>
      <Show when={dragging() && props.dnd.dragging()}>
        {(state) => (
          <Portal>
            <div
              class="pointer-events-none fixed top-0 left-0 z-[9999] max-w-64 truncate rounded-md border border-border bg-surface/95 px-3 py-1.5 text-[13px] font-medium text-surface-fg shadow-popover backdrop-blur-md"
              style={{
                transform: `translate3d(${state().x + 12}px, ${state().y + 12}px, 0)`,
              }}
            >
              {state().label || "Moving item"}
            </div>
          </Portal>
        )}
      </Show>
    </>
  );
}

/**
 * Marks a container as a drop target for a `Kit.createDragDrop` controller
 * and/or notes dragged from the sidebar, tabs, Essentials, or tag folders.
 * Sets `data-over` when a compatible item or sidebar note is dragged over it.
 */
export function DropZone<Item = unknown, Target = string>(props: {
  dnd?: DragDropController<Item, Target>;
  id?: Target;
  /** Called when a note from the sidebar/tabs is dropped on this zone. */
  onNoteDrop?: (noteId: string) => void;
  class?: string;
  children: JSX.Element;
}) {
  const zoneKey = `z-${nextZoneId++}`;
  if (props.dnd && props.id !== undefined) {
    const unregister = props.dnd._registerZone(zoneKey, props.id);
    onCleanup(unregister);
  }

  const [sidebarOver, setSidebarOver] = createSignal(false);
  let dragDepth = 0;

  const acceptsSidebarNote = () =>
    Boolean(props.onNoteDrop || (props.dnd?._onNoteDrop && props.id !== undefined));

  const isSidebarNoteDrag = (event: DragEvent) =>
    acceptsSidebarNote() && Boolean(event.dataTransfer?.types.includes(tabMime));

  const over = () =>
    sidebarOver() ||
    (props.dnd !== undefined && props.id !== undefined && props.dnd.isOver(props.id));

  return (
    <div
      class={props.class}
      data-dnd-group={props.dnd?._groupId}
      data-dnd-zone={props.dnd ? zoneKey : undefined}
      data-over={over() ? "" : undefined}
      onDragEnter={(event) => {
        if (!isSidebarNoteDrag(event)) return;
        event.preventDefault();
        dragDepth++;
        setSidebarOver(true);
      }}
      onDragOver={(event) => {
        if (!isSidebarNoteDrag(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        if (!sidebarOver()) setSidebarOver(true);
      }}
      onDragLeave={(event) => {
        if (!isSidebarNoteDrag(event)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) setSidebarOver(false);
      }}
      onDrop={(event) => {
        if (!acceptsSidebarNote()) return;
        const noteId = event.dataTransfer?.getData(tabMime);
        dragDepth = 0;
        setSidebarOver(false);
        if (!noteId) return;
        event.preventDefault();
        event.stopPropagation();
        props.onNoteDrop?.(noteId);
        if (props.dnd?._onNoteDrop && props.id !== undefined) {
          props.dnd._onNoteDrop(noteId, props.id);
        }
      }}
    >
      {props.children}
    </div>
  );
}
