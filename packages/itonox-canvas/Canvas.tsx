/** @jsxImportSource @solidjs/web */
import { readTags } from "@itonox/query/tags";
import { Icon } from "@itonox/ui/Icon";
import { SlidersHorizontal } from "lucide";
import { viewportCoordsToSceneCoords } from "@excalidraw/common";
import { CaptureUpdateAction } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { noteIdFromTab } from "@itonox/core/spaces";
import { useApp } from "@itonox/core/context";
import { fileImporterFor, points } from "@itonox/core/extensions";
import {
  insertInteractiveEmbed,
  mountInteractiveEmbed,
} from "@itonox/interactive/renderer/embed";
import { isKind, type Note, type NoteOf } from "@itonox/core/notes";
import { tabMime } from "@itonox/ui/dragMime";
import { cn } from "@itonox/ui/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@itonox/ui/Popover";
import { fadeLayer } from "@itonox/ui/styles";
import { NoteTags } from "@itonox/properties/ui/NoteTags";
import { isEmptyValue } from "@itonox/property-types/scalars";
import { NoteProperties } from "@itonox/properties/NoteProperties";
import { CanvasIsland } from "./CanvasIsland.react";

/** Minimum number of recently viewed canvases to keep warm in memory. */
const minPoolSize = 12;

/**
 * One kept-alive canvas slot for a single note id. Renders at full layout size
 * (hidden via `visibility: hidden` + `inert` when inactive) so switching
 * workspaces is a pure CSS visibility flip with zero React or Excalidraw work.
 */
function CanvasSlot(props: { id: string; active: boolean }) {
  const app = useApp();
  let host!: HTMLDivElement;
  let root: Root | undefined;
  let api: ExcalidrawImperativeAPI | null = null;
  let lastElements: NoteOf<"canvas">["elements"] | undefined;
  let lastFiles: NoteOf<"canvas">["files"] | undefined;
  let lastWidth = 0;
  let lastHeight = 0;
  let switching = false;
  const viewMode = createMemo(() => {
    return app.notesById().get(props.id)?.properties?.["read-only"] === true;
  });

  function renderIsland(note: NoteOf<"canvas">) {
    return h(CanvasIsland, {
      note,
      appearance: app.canvasAppearance(),
      viewModeEnabled: viewMode(),
      onApi: (instance) => {
        api = instance;
        lastWidth = host.clientWidth;
        lastHeight = host.clientHeight;
        if (props.active) {
          app.setCanvasApi(instance);
          requestAnimationFrame(() => {
            if (props.active) app.focusPendingElement(instance);
          });
        }
      },
      onChange: (elements: readonly ExcalidrawElement[], files: BinaryFiles) => {
        if (!props.active || switching) return;
        app.onCanvasChange(props.id, elements, files);
      },
      mountInteractiveEmbed: (container: HTMLElement, noteId: string) =>
        mountInteractiveEmbed(container, app, noteId),
    });
  }

  // Update React props only when appearance or the read-only property changes.
  createEffect(
    () => ({ appearance: app.canvasAppearance(), viewMode: viewMode() }),
    () => {
      const note = app.latestNotes().find((item) => item.id === props.id);
      if (!note || !isKind(note, "canvas")) return;
      if (!root) {
        lastElements = note.elements;
        lastFiles = note.files;
        root = createRoot(host);
      }
      root.render(renderIsland(note));
    },
  );

  // Activation effect: zero React re-renders on space switch.
  createEffect(
    () => props.active,
    (active) => {
      if (!active) {
        if (
          document.activeElement instanceof HTMLElement &&
          host.contains(document.activeElement)
        ) {
          document.activeElement.blur();
        }
        lastWidth = host.clientWidth;
        lastHeight = host.clientHeight;
        app.flushCanvasChanges();
        const latest = app.latestNotes().find((item) => item.id === props.id);
        lastElements = latest && isKind(latest, "canvas") ? latest.elements : undefined;
        lastFiles = latest && isKind(latest, "canvas") ? latest.files : undefined;
        return;
      }

      if (!api) return;

      const note = app.latestNotes().find((item) => item.id === props.id);
      if (
        note &&
        isKind(note, "canvas") &&
        (lastElements !== note.elements || lastFiles !== note.files)
      ) {
        // Sync only if the note changed externally (e.g. Git or OneNote sync) while hidden.
        switching = true;
        try {
          const currentFiles = api.getFiles();
          const nextFiles = note.files ?? {};
          for (const key of Object.keys(currentFiles)) {
            if (!(key in nextFiles)) delete currentFiles[key];
          }
          const fileList = Object.values(nextFiles);
          if (fileList.length) api.addFiles(fileList);
          api.updateScene({
            elements: structuredClone(note.elements) as ExcalidrawElement[],
            captureUpdate: CaptureUpdateAction.NEVER,
          });
          lastElements = note.elements;
          lastFiles = note.files;
        } finally {
          switching = false;
        }
      }

      app.setCanvasApi(api);
      const instance = api;
      // Only refresh Excalidraw's bounds if the window/sidebar resized while hidden.
      const resized =
        host.clientWidth !== lastWidth || host.clientHeight !== lastHeight;
      if (resized) {
        lastWidth = host.clientWidth;
        lastHeight = host.clientHeight;
        instance.refresh();
      }
      app.focusPendingElement(instance);
    },
  );

  // Excalidraw's own drop handler only understands images and scenes, so a
  // dropped file of another type (a PDF) would fail with "Couldn't load
  // invalid file". Intercept it in the capture phase and hand it to the
  // extension that imports it instead.
  const onDragOver = (event: DragEvent) => {
    if (!props.active || !event.dataTransfer?.types.includes(tabMime)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (event: DragEvent) => {
    if (!props.active) return;
    if (viewMode()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const draggedTabId = event.dataTransfer?.getData(tabMime);
    if (draggedTabId && api) {
      const dragged = app.notesById().get(draggedTabId);
      if (dragged && isKind(dragged, "interactive")) {
        event.preventDefault();
        event.stopPropagation();
        const at = viewportCoordsToSceneCoords(event, api.getAppState());
        insertInteractiveEmbed(api, dragged.id, {
          x: Math.round(at.x - 240),
          y: Math.round(at.y - 180),
        });
        return;
      }
    }
    const importers = points.importers.items();
    const file = Array.from(event.dataTransfer?.files ?? []).find(
      (item) => !!fileImporterFor(item, importers),
    );
    if (!file) return;
    event.preventDefault();
    event.stopPropagation();
    // Place the first page's top-left corner where the file was dropped.
    const at = api
      ? viewportCoordsToSceneCoords(event, api.getAppState())
      : undefined;
    void app.importFile(file, at);
  };

  onSettled(() => {
    host.addEventListener("dragover", onDragOver, true);
    host.addEventListener("drop", onDrop, true);
    return () => {
      host.removeEventListener("dragover", onDragOver, true);
      host.removeEventListener("drop", onDrop, true);
      if (props.active) app.flushCanvasChanges();
      root?.unmount();
      root = undefined;
      if (api && app.canvasApi() === api) app.setCanvasApi(null);
      api = null;
    };
  });

  return (
    <div
      class={cn(fadeLayer, "data-active:z-1")}
      data-active={props.active ? "" : undefined}
      aria-hidden={props.active ? undefined : "true"}
      inert={!props.active}
    >
      <div
        class="relative isolate min-h-0 min-w-0 flex-1 overflow-hidden rounded-[inherit] [contain:strict] [&_.excalidraw]:size-full [&_.excalidraw]:[--ui-font:var(--font-ui)] [&_.excalidraw-container]:size-full"
        ref={host}
      />
    </div>
  );
}

const maxInlineCanvasTags = 3;

/**
 * Floating bottom-center tag island for Excalidraw notes, aligned with
 * Excalidraw's own bottom controls. Stays a single compact row (up to 3 tags)
 * and opens a popover upward when a note carries more. A properties button
 * opens the note's property editor in a popover.
 */
function CanvasTags(props: { note: Note }) {
  const app = useApp();
  const allTags = createMemo(() => readTags(props.note));
  const propertyCount = () =>
    app.properties.visible().filter(({ property }) => {
      const value = app.properties.read(props.note, property.id);
      return property.access === "editable" && value !== undefined && !isEmptyValue(value);
    }).length;
  const inlineTags = () => allTags().slice(0, maxInlineCanvasTags);
  const overflowCount = () => Math.max(0, allTags().length - maxInlineCanvasTags);

  return (
    <div
      class="canvas-tags-bar"
      data-empty={allTags().length === 0 && !propertyCount() ? "" : undefined}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <NoteTags note={props.note} tags={inlineTags()} class="canvas-tags-row">
        <Show when={overflowCount() > 0}>
          <Popover>
            <PopoverTrigger
              render={(part) => (
                <button
                  {...part}
                  type="button"
                  class="note-badge canvas-tags-more"
                  aria-label={`Show all ${allTags().length} tags`}
                  title={`Show all ${allTags().length} tags`}
                >
                  +{overflowCount()}
                </button>
              )}
            />
            <PopoverContent
              side="top"
              sideOffset={8}
              class="canvas-tags-popover"
              onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
              onWheel={(event: WheelEvent) => event.stopPropagation()}
            >
              <NoteTags note={props.note} class="note-card-tags" />
            </PopoverContent>
          </Popover>
        </Show>
      </NoteTags>
      <Popover>
        <PopoverTrigger
          render={(part) => (
            <button
              {...part}
              type="button"
              class="note-badge canvas-properties-trigger"
              aria-label={`Properties${propertyCount() ? `, ${propertyCount()} set` : ""}`}
              title="Properties"
            >
              <Icon icon={SlidersHorizontal} size={11} />
              <Show when={propertyCount()}>{propertyCount()}</Show>
            </button>
          )}
        />
        <PopoverContent
          side="top"
          sideOffset={8}
          class="canvas-properties-popover"
          onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
          onWheel={(event: WheelEvent) => event.stopPropagation()}
        >
          <NoteProperties note={props.note} expanded />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Pool of kept-alive Excalidraw canvases: mounts the active canvas immediately,
 * pre-warms other spaces' active canvases in the background on idle, and keeps
 * recent canvases warm so switching workspaces is instantaneous.
 */
export function Canvas(props: { active: boolean }) {
  const app = useApp();
  const [pool, setPool] = createSignal<string[]>([]);
  const lastUsed = new Map<string, number>();
  let useTick = 0;

  const isCanvas = (note: Note | undefined): note is NoteOf<"canvas"> =>
    !!note && isKind(note, "canvas");

  const activeCanvasId = createMemo(() => {
    const note = app.activeNote();
    return isCanvas(note) ? note.id : undefined;
  });

  // All canvas notes pinned to workspaces: active in any space, essentials,
  // pinned tabs, and open tabs. Ordered by priority so other spaces' active
  // canvases preload first, followed by essentials, pinned, and open tabs.
  const preloadCanvasIds = createMemo(() => {
    const byId = app.notesById();
    const seen = new Set<string>();
    const ordered: string[] = [];
    const add = (key: string | null) => {
      const id = noteIdFromTab(key);
      if (!id || seen.has(id)) return;
      if (!isCanvas(byId.get(id))) return;
      seen.add(id);
      ordered.push(id);
    };
    const state = app.spacesState();
    // 1. Every space's active canvas first (instant workspace switches).
    for (const space of state.spaces) add(space.active);
    // 2. Essentials and pinned tabs across all spaces.
    for (const id of state.essentials) add(id);
    for (const space of state.spaces) {
      for (const id of space.pinned) add(id);
    }
    // 3. Open tabs across all spaces.
    for (const space of state.spaces) {
      for (const id of space.tabs) add(id);
      add(space.preview);
    }
    return { ordered, set: seen };
  });

  function touchPool(id: string) {
    lastUsed.set(id, ++useTick);
    setPool((current) => {
      // Keep existing slots in stable DOM order so mounted React roots never move.
      if (current.includes(id)) return current;
      const byId = app.notesById();
      const pinned = preloadCanvasIds().set;
      const maxSize = Math.max(minPoolSize, pinned.size + 4);
      const live = current.filter((item) => isCanvas(byId.get(item)));
      live.push(id);
      // Evict least-recently-used non-open canvases past the cap.
      while (live.length > maxSize) {
        let victim = -1;
        let oldest = Infinity;
        for (let i = 0; i < live.length; i++) {
          const item = live[i]!;
          if (item === id || pinned.has(item)) continue;
          const used = lastUsed.get(item) ?? 0;
          if (used < oldest) {
            oldest = used;
            victim = i;
          }
        }
        if (victim < 0) break;
        live.splice(victim, 1);
      }
      return live;
    });
  }

  // Mount the active canvas immediately whenever it changes.
  createEffect(
    () => ({ active: props.active, id: activeCanvasId() }),
    ({ active, id }) => {
      if (active && id) touchPool(id);
    },
  );

  // Drop deleted notes from the pool.
  createEffect(
    () => app.notesById(),
    (byId) => {
      setPool((current) => {
        const next = current.filter((id) => isCanvas(byId.get(id)));
        return next.length === current.length ? current : next;
      });
    },
  );

  // Mount EVERY space's active canvas immediately when ready (no idle delay,
  // no stagger) so every workspace is loaded at all times.
  createEffect(
    () => ({
      ready: app.ready(),
      spaces: app.spaces(),
      byId: app.notesById(),
    }),
    ({ ready, spaces, byId }) => {
      if (!ready) return;
      const spaceActive: string[] = [];
      for (const space of spaces) {
        const id = noteIdFromTab(space.active);
        if (id && isCanvas(byId.get(id)) && !spaceActive.includes(id)) spaceActive.push(id);
      }
      if (!spaceActive.length) return;
      for (const id of spaceActive) lastUsed.set(id, ++useTick);
      setPool((current) => {
        const missing = spaceActive.filter((id) => !current.includes(id));
        if (!missing.length) return current;
        return [...current, ...missing];
      });
    },
  );

  // Pre-warm secondary canvases (essentials, pinned tabs, open tabs) on idle
  // so tab switches within any space are also instant.
  createEffect(
    () => ({
      ready: app.ready(),
      targets: preloadCanvasIds().ordered,
      mounted: pool(),
    }),
    ({ ready, targets, mounted }) => {
      if (!ready) return;
      const next = targets.find((id) => !mounted.includes(id));
      if (!next) return;
      const handle = window.requestIdleCallback(
        () => touchPool(next),
        { timeout: 600 },
      );
      return () => window.cancelIdleCallback(handle);
    },
  );

  const activeCanvasNote = createMemo(() => {
    const note = app.activeNote();
    return isCanvas(note) ? note : undefined;
  });

  return (
    <div class="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[inherit] [contain:strict]">
      <For each={pool()}>
        {(id) => (
          <CanvasSlot
            id={id}
            active={props.active && activeCanvasId() === id}
          />
        )}
      </For>
      <Show when={props.active ? activeCanvasNote() : undefined}>
        {(note) => <CanvasTags note={note()} />}
      </Show>
    </div>
  );
}
