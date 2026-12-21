/** @jsxImportSource @solidjs/web */
import { readTags } from "@itonox/query/tags";
import { Icon } from "@itonox/ui/Icon";
import { LayoutPanelTop, Pin, SlidersHorizontal } from "lucide";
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
import {
  insertOrFocusPropertiesCard,
  mountPropertiesCard,
} from "./propertiesCard";
import {
  CanvasPropertiesModeSwitch,
  type CanvasPropertiesMode,
} from "./propertiesMode";
import {
  defaultStampHeight,
  defaultStampWidth,
  findPropertyStamps,
  insertPropertyStamp,
  insertSetPropertyStamps,
  mountPropertyStamp,
  propertyStampMime,
} from "./propertyStamp";

/** Maximum number of recently viewed canvases to keep warm in memory. */
const maxPoolSize = 3;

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
  const noteSignal = createMemo(() => app.notesById().get(props.id));
  const viewMode = createMemo(() => {
    return noteSignal()?.properties?.["read-only"] === true;
  });

  function handleModeSelect(mode: CanvasPropertiesMode) {
    if (!api || viewMode()) return;
    if (mode === "card") {
      insertOrFocusPropertiesCard(api);
    } else if (mode === "stamps") {
      const current = noteSignal();
      if (current && findPropertyStamps(api).length === 0) {
        insertSetPropertyStamps(api, app, current);
      }
    }
  }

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
      mountPropertiesCard: (container: HTMLElement) =>
        mountPropertiesCard(
          container,
          app,
          props.id,
          (propertyId) => {
            if (api && !viewMode()) insertPropertyStamp(api, propertyId);
          },
          handleModeSelect,
        ),
      mountPropertyStamp: (container: HTMLElement, propertyId: string) =>
        mountPropertyStamp(container, app, props.id, propertyId),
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
    if (!props.active) return;
    const types = event.dataTransfer?.types;
    if (!types?.includes(tabMime) && !types?.includes(propertyStampMime)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "copy";
  };
  const onDrop = (event: DragEvent) => {
    if (!props.active) return;
    if (viewMode()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const draggedPropertyId = event.dataTransfer?.getData(propertyStampMime);
    if (draggedPropertyId && api) {
      event.preventDefault();
      event.stopPropagation();
      const at = viewportCoordsToSceneCoords(event, api.getAppState());
      insertPropertyStamp(api, draggedPropertyId, {
        x: Math.round(at.x - defaultStampWidth / 2),
        y: Math.round(at.y - defaultStampHeight / 2),
      });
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
      class="absolute bottom-4 left-1/2 z-4 box-border flex h-9 max-w-[min(560px,calc(100%-280px))] -translate-x-1/2 items-center rounded-md bg-surface/84 px-2 shadow-[inset_0_0_0_1px_var(--border),0_4px_16px_-4px_oklch(0_0_0/16%)] backdrop-blur-[16px] backdrop-saturate-[1.4] transition-opacity duration-160 ease-out data-empty:opacity-55 data-empty:focus-within:opacity-100 data-empty:hover:opacity-100"
      data-empty={allTags().length === 0 && !propertyCount() ? "" : undefined}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <NoteTags note={props.note} tags={inlineTags()} class="canvas-tags-row flex min-w-0 flex-nowrap items-center gap-[5px]">
        <Show when={overflowCount() > 0}>
          <Popover>
            <PopoverTrigger
              render={(part) => (
                <button
                  {...part}
                  type="button"
                  class="note-badge flex-none"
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
              class="w-[min(360px,calc(100vw-32px))] p-2.5"
              onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
              onWheel={(event: WheelEvent) => event.stopPropagation()}
            >
              <NoteTags note={props.note} />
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
              class="note-badge ml-[5px] flex-none gap-1"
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
          class="w-[min(440px,calc(100vw-32px))] px-2 py-1.5"
          onKeyDown={(event: KeyboardEvent) => event.stopPropagation()}
          onWheel={(event: WheelEvent) => event.stopPropagation()}
        >
          <div class="mb-1 flex items-center justify-between gap-2 border-b border-border px-0.5 pt-0.5 pb-1.5">
            <CanvasPropertiesModeSwitch
              onSelect={(mode) => {
                const api = app.canvasApi();
                if (!api) return;
                if (mode === "card") {
                  insertOrFocusPropertiesCard(api);
                } else if (mode === "stamps" && findPropertyStamps(api).length === 0) {
                  insertSetPropertyStamps(api, app, props.note);
                }
              }}
            />
            <div class="inline-flex items-center gap-1">
              <button
                type="button"
                class="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-sm px-[7px] text-[11px] font-medium text-surface-muted hover:bg-field-hover hover:text-surface-fg"
                title="Place or focus draggable Properties Card on canvas"
                onClick={() => {
                  const api = app.canvasApi();
                  if (api) insertOrFocusPropertiesCard(api);
                }}
              >
                <Icon icon={LayoutPanelTop} size={12} />
                Card
              </button>
              <button
                type="button"
                class="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-sm px-[7px] text-[11px] font-medium text-surface-muted hover:bg-field-hover hover:text-surface-fg"
                title="Place stamps for all set properties on canvas"
                onClick={() => {
                  const api = app.canvasApi();
                  if (api) insertSetPropertyStamps(api, app, props.note);
                }}
              >
                <Icon icon={Pin} size={12} />
                Stamps
              </button>
            </div>
          </div>
          <NoteProperties
            note={props.note}
            expanded
            onStamp={(propertyId) => {
              const api = app.canvasApi();
              if (api) insertPropertyStamp(api, propertyId);
            }}
            stampDragMime={propertyStampMime}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * Small LRU pool of kept-alive Excalidraw canvases: mounts canvases on demand
 * and keeps the most recently used ones warm for fast back-and-forth switching
 * without holding dozens of Excalidraw instances and GPU canvases in memory.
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

  function touchPool(id: string) {
    lastUsed.set(id, ++useTick);
    setPool((current) => {
      // Keep existing slots in stable DOM order so mounted React roots never move.
      if (current.includes(id)) return current;
      const byId = app.notesById();
      const live = current.filter((item) => isCanvas(byId.get(item)));
      live.push(id);
      // Evict least-recently-used canvases past the cap.
      while (live.length > maxPoolSize) {
        let victim = -1;
        let oldest = Infinity;
        for (let i = 0; i < live.length; i++) {
          const item = live[i]!;
          if (item === id) continue;
          const used = lastUsed.get(item) ?? 0;
          if (used < oldest) {
            oldest = used;
            victim = i;
          }
        }
        if (victim < 0) break;
        const [removed] = live.splice(victim, 1);
        if (removed) lastUsed.delete(removed);
      }
      return live;
    });
  }

  // Mount the active canvas on demand whenever it changes.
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
