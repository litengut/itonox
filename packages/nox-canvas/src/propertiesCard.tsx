/** @jsxImportSource @solidjs/web */
import { CaptureUpdateAction, getCommonBounds, newEmbeddableElement } from "@excalidraw/element";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { render } from "@solidjs/web";
import { SlidersHorizontal } from "lucide";
import { Show } from "solid-js";
import { PreviewContext, previewAppOf } from "@nox/core/context";
import { noteTitle } from "@nox/core/notes";
import { NoteProperties } from "@nox/properties/NoteProperties";
import { NoteTags } from "@nox/properties/ui/NoteTags";
import { Icon } from "@nox/ui/Icon";
import {
  CanvasPropertiesModeSwitch,
  type CanvasPropertiesMode,
} from "./propertiesMode";
import { propertyStampMime } from "./propertyStamp";
import { ServicesContext, useServices, type CoreServices } from "@nox/core/extensions";

export const propertiesCardLink = "nox://properties";
export const defaultCardWidth = 340;
export const defaultCardHeight = 300;

export function isPropertiesCardLink(link: string | null | undefined) {
  if (!link) return false;
  // Canvases saved before the rename link to `itonox://properties`.
  if (link.startsWith("itonox://")) link = "nox://" + link.slice("itonox://".length);
  return link === propertiesCardLink || link.startsWith(`${propertiesCardLink}?`);
}

function PropertiesCard(props: {
  noteId: string;
  onStamp: (propertyId: string) => void;
  onModeSelect?: (mode: CanvasPropertiesMode) => void;
}) {
  const { notes } = useServices();
  const note = () => notes.byId().get(props.noteId);

  return (
    <Show when={note()}>
      {(current) => (
        <div class="box-border flex size-full flex-col overflow-hidden rounded-[var(--embeddable-radius,var(--radius-md))] bg-surface font-sans text-surface-fg shadow-[inset_0_0_0_1px_var(--border),0_6px_20px_-8px_oklch(0_0_0/18%)]">
          <div class="flex h-8 flex-none items-center gap-1.5 border-b border-border bg-surface-2 pr-2 pl-2.5 text-[12px] select-none">
            <Icon
              icon={SlidersHorizontal}
              size={12}
              class="flex-none text-surface-muted"
            />
            <span class="min-w-0 flex-1 truncate font-semibold">
              {noteTitle(current()) || "Untitled"}
            </span>
            <CanvasPropertiesModeSwitch
              onSelect={props.onModeSelect}
            />
          </div>
          <div class="scroll-on-move flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto px-2.5 py-2">
            <NoteTags note={current()} class="flex flex-wrap items-center gap-[5px] border-b border-border/60 pb-1" />
            <NoteProperties
              note={current()}
              expanded
              onStamp={props.onStamp}
              stampDragMime={propertyStampMime}
            />
          </div>
        </div>
      )}
    </Show>
  );
}

/**
 * Mounts the draggable Properties Card inside an Excalidraw embeddable host.
 * Returns a dispose function.
 */
export function mountPropertiesCard(
  host: HTMLElement,
  services: CoreServices,
  noteId: string,
  onStamp: (propertyId: string) => void,
  onModeSelect?: (mode: CanvasPropertiesMode) => void,
) {
  return render(
    () => (
      <ServicesContext value={services}>
        <PreviewContext value={previewAppOf(services)}>
          <PropertiesCard
            noteId={noteId}
            onStamp={onStamp}
            onModeSelect={onModeSelect}
          />
        </PreviewContext>
      </ServicesContext>
    ),
    host,
  );
}

/**
 * Finds an existing Properties Card element on the canvas, if one is present.
 */
export function findPropertiesCard(api: ExcalidrawImperativeAPI) {
  return api
    .getSceneElements()
    .find(
      (el) =>
        el.type === "embeddable" &&
        !el.isDeleted &&
        isPropertiesCardLink(el.link),
    );
}

/**
 * Inserts a draggable Properties Card element onto the Excalidraw canvas,
 * or focuses the existing one if already placed.
 */
export function insertOrFocusPropertiesCard(
  api: ExcalidrawImperativeAPI,
  options?: { x?: number; y?: number; width?: number; height?: number },
) {
  const existing = findPropertiesCard(api);
  if (existing) {
    api.updateScene({
      appState: {
        selectedElementIds: { [existing.id]: true },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.scrollToContent([existing], { animate: true });
    return existing;
  }

  const width = options?.width ?? defaultCardWidth;
  const height = options?.height ?? defaultCardHeight;
  const appState = api.getAppState();
  const live = api.getSceneElements();
  let x = options?.x;
  let y = options?.y;
  if (x === undefined || y === undefined) {
    if (live.length) {
      const [, minY, maxX] = getCommonBounds(live);
      if (x === undefined) x = Math.round(maxX + 64);
      if (y === undefined) y = Math.round(minY);
    } else {
      const zoom = appState.zoom.value || 1;
      const centerX = -appState.scrollX + appState.width / (2 * zoom);
      const centerY = -appState.scrollY + appState.height / (2 * zoom);
      if (x === undefined) x = Math.round(centerX - width / 2);
      if (y === undefined) y = Math.round(centerY - height / 2);
    }
  }

  const [created] = restoreElements(
    [
      newEmbeddableElement({
        type: "embeddable",
        x,
        y,
        width,
        height,
        link: propertiesCardLink,
        strokeColor: "#868e96",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
      }),
    ],
    null,
    { refreshDimensions: false },
  );
  if (!created) throw new Error("Failed to create properties card element.");

  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), created],
    appState: {
      selectedElementIds: { [created.id]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent([created], { animate: true });
  return created;
}
