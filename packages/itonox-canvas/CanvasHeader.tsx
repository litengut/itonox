/** @jsxImportSource @solidjs/web */
import { getCommonBounds } from "@excalidraw/element";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { ArrowUp } from "lucide";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { noteTitle, type Note } from "@itonox/core/notes";
import { NoteProperties } from "@itonox/properties/NoteProperties";
import { NoteTags } from "@itonox/properties/ui/NoteTags";
import { Icon } from "@itonox/ui/Icon";
import {
  CanvasPropertiesModeSwitch,
  type CanvasPropertiesMode,
} from "./propertiesMode";
import { propertyStampMime } from "./propertyStamp";

const defaultAnchorX = 80;
const defaultAnchorY = 96;
const defaultHeaderWidth = 420;
const defaultHeaderOffset = 220;

/**
 * World-space note header anchored directly on the Excalidraw canvas.
 * Pans and zooms in lockstep with the scene and never becomes a selectable
 * canvas element.
 */
export function CanvasHeader(props: {
  note: Note;
  api: ExcalidrawImperativeAPI | null;
  active: boolean;
  onStamp: (propertyId: string) => void;
  onModeSelect: (mode: CanvasPropertiesMode) => void;
}) {
  const app = useApp();
  let cardRef: HTMLDivElement | undefined;

  const [viewport, setViewport] = createSignal({
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
    width: 1200,
    height: 800,
  });
  const [anchor, setAnchor] = createSignal<{
    noteId: string;
    x: number;
    y: number;
  } | null>(null);
  const [editingTitle, setEditingTitle] = createSignal(false);
  const [draftTitle, setDraftTitle] = createSignal("");

  function computeInitialAnchor(api: ExcalidrawImperativeAPI, noteId: string) {
    const elements = api.getSceneElements();
    if (!elements.length) {
      return { noteId, x: defaultAnchorX, y: defaultAnchorY };
    }
    const [minX, minY] = getCommonBounds(elements);
    const height = cardRef?.offsetHeight || defaultHeaderOffset;
    return {
      noteId,
      x: Math.round(minX),
      y: Math.round(minY - height - 44),
    };
  }

  function syncViewport(api: ExcalidrawImperativeAPI) {
    const state = api.getAppState();
    setViewport({
      scrollX: state.scrollX,
      scrollY: state.scrollY,
      zoom: state.zoom.value || 1,
      width: state.width || 1200,
      height: state.height || 800,
    });
  }

  createEffect(
    () => ({ api: props.api, active: props.active, noteId: props.note.id }),
    ({ api, active, noteId }) => {
      if (!api || !active) return;
      syncViewport(api);
      if (anchor()?.noteId !== noteId) {
        setAnchor(computeInitialAnchor(api, noteId));
      }
      const unsub = api.onScrollChange((scrollX, scrollY, zoom) => {
        const state = api.getAppState();
        setViewport({
          scrollX,
          scrollY,
          zoom: zoom.value || 1,
          width: state.width || 1200,
          height: state.height || 800,
        });
      });
      onCleanup(() => unsub());
    },
  );

  const screenPos = () => {
    const pos = anchor();
    const vp = viewport();
    if (!pos) return null;
    const x = (pos.x + vp.scrollX) * vp.zoom;
    const y = (pos.y + vp.scrollY) * vp.zoom;
    const width = (cardRef?.offsetWidth || defaultHeaderWidth) * vp.zoom;
    const height = (cardRef?.offsetHeight || defaultHeaderOffset) * vp.zoom;
    const offscreen =
      x + width < 24 ||
      x > vp.width - 24 ||
      y + height < 24 ||
      y > vp.height - 24;
    return { x, y, zoom: vp.zoom, offscreen };
  };

  function jumpToHeader() {
    const api = props.api;
    const pos = anchor();
    if (!api || !pos) return;
    const state = api.getAppState();
    const zoom = state.zoom.value || 1;
    api.updateScene({
      appState: {
        scrollX: Math.round(-pos.x + 80 / zoom),
        scrollY: Math.round(-pos.y + 92 / zoom),
      },
    });
  }

  function startRename() {
    setDraftTitle(noteTitle(props.note));
    setEditingTitle(true);
  }

  function commitRename() {
    if (!editingTitle()) return;
    setEditingTitle(false);
    const trimmed = draftTitle().trim();
    if (trimmed && trimmed !== noteTitle(props.note)) {
      app.renameNote(props.note.id, trimmed);
    }
  }

  return (
    <Show when={screenPos()}>
      {(pos) => (
        <>
          <div
            class="canvas-world-header-layer"
            data-far={pos().zoom < 0.25 ? "" : undefined}
          >
            <div
              ref={cardRef}
              class="canvas-world-header"
              style={{
                transform: `translate3d(${pos().x}px, ${pos().y}px, 0) scale(${pos().zoom})`,
              }}
              onKeyDown={(event) => event.stopPropagation()}
              onWheel={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <div class="canvas-world-header-top">
                <Show
                  when={editingTitle()}
                  fallback={
                    <h1
                      class="canvas-world-header-title"
                      title="Click to rename"
                      onClick={startRename}
                    >
                      {noteTitle(props.note) || "Untitled"}
                    </h1>
                  }
                >
                  <input
                    class="canvas-world-header-title-input"
                    value={draftTitle()}
                    autofocus
                    onInput={(event) => setDraftTitle(event.currentTarget.value)}
                    onBlur={commitRename}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitRename();
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingTitle(false);
                      }
                    }}
                  />
                </Show>
                <CanvasPropertiesModeSwitch
                  class="canvas-world-header-modes"
                  onSelect={props.onModeSelect}
                />
              </div>
              <NoteTags note={props.note} class="canvas-world-header-tags" />
              <NoteProperties
                note={props.note}
                expanded
                onStamp={props.onStamp}
                stampDragMime={propertyStampMime}
              />
            </div>
          </div>

          <Show when={pos().offscreen}>
            <button
              type="button"
              class="canvas-header-return"
              onClick={jumpToHeader}
              title="Pan back to note header"
            >
              <Icon icon={ArrowUp} size={12} />
              <span class="truncate">{noteTitle(props.note) || "Untitled"}</span>
            </button>
          </Show>
        </>
      )}
    </Show>
  );
}
