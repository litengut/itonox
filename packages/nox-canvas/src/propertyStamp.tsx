/** @jsxImportSource @solidjs/web */
import { CaptureUpdateAction, getCommonBounds, newEmbeddableElement } from "@excalidraw/element";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Dynamic, render } from "@solidjs/web";
import { AlertCircle } from "lucide";
import { Show } from "solid-js";
import { PreviewContext, previewAppOf } from "@nox/core/context";
import { valueToText, type PropertyCatalog, type PropertyValue } from "@nox/core/properties";
import type { Note } from "@nox/core/notes";
import { propertyIcon } from "@nox/properties/propertySettingsModel";
import { isEmptyValue } from "@nox/property-types/scalars";
import { Icon } from "@nox/ui/Icon";
import "@nox/property-types/properties.css";
import { ServicesContext, useServices, type CoreServices } from "@nox/core/extensions";

export const propertyStampPrefix = "nox://property/";
export const propertyStampMime = "application/x-nox-property";

export const defaultStampWidth = 240;
export const defaultStampHeight = 42;

export function propertyStampLink(propertyId: string) {
  return `${propertyStampPrefix}${encodeURIComponent(propertyId)}`;
}

export function parsePropertyStampLink(link: string | null | undefined) {
  // Canvases saved before the rename link to `itonox://property/...`.
  if (link?.startsWith("itonox://")) link = "nox://" + link.slice("itonox://".length);
  if (!link || !link.startsWith(propertyStampPrefix)) return null;
  const rest = link.slice(propertyStampPrefix.length).split(/[?#]/)[0];
  if (!rest) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

function PropertyStamp(props: { noteId: string; propertyId: string }) {
  const { notes, properties, propertyActions } = useServices();
  const note = () => notes.byId().get(props.noteId);
  const entry = () => properties.get(props.propertyId);

  return (
    <Show
      when={note() && entry()}
      fallback={
        <div class="box-border flex size-full items-center gap-1.5 overflow-hidden rounded-[var(--embeddable-radius,999px)] bg-surface/94 px-2.5 font-sans text-[12px] text-surface-fg shadow-[inset_0_0_0_1px_var(--border),0_2px_10px_-3px_oklch(0_0_0/14%)] justify-center text-surface-muted">
          <Icon icon={AlertCircle} size={12} class="flex-none" />
          <span>Missing property</span>
        </div>
      }
    >
      {(() => {
        const currentNote = () => note()!;
        const property = () => entry()!.property;
        const value = () => properties.read(currentNote(), property().id);
        const set = (next: PropertyValue | undefined) => {
          propertyActions.setProperty(currentNote().id, property().id, next);
        };
        const readonlyText = () => {
          const raw = value();
          const spec = properties.spec(property().type.id);
          const empty =
            raw === undefined ||
            raw === false ||
            (spec?.isEmpty?.(raw) ?? isEmptyValue(raw));
          if (empty) return "—";
          return valueToText(properties.spec, property().type, raw);
        };

        return (
          <div
            class="box-border flex size-full items-center gap-1.5 overflow-hidden rounded-[var(--embeddable-radius,999px)] bg-surface/94 px-2.5 font-sans text-[12px] text-surface-fg shadow-[inset_0_0_0_1px_var(--border),0_2px_10px_-3px_oklch(0_0_0/14%)]"
            data-type={property().type.id}
            data-readonly={property().access !== "editable" ? "" : undefined}
          >
            <span
              class="inline-flex max-w-[45%] flex-none items-center gap-[5px] text-surface-muted"
              title={property().name}>
              <Icon
                icon={propertyIcon(properties, property())}
                size={12}
                class="flex-none"
              />
              <span class="truncate font-medium">{property().name}</span>
            </span>
            <span class="flex-none text-fg-faint" aria-hidden="true">
              ·
            </span>
            <span class="flex min-w-0 flex-1 items-center">
              <Show
                when={property().access === "editable"}
                fallback={
                  <span class="truncate text-surface-fg">{readonlyText()}</span>
                }
              >
                <Dynamic
                  component={property().render(property().type)}
                  note={currentNote()}
                  property={property()}
                  value={value()}
                  place="panel"
                  announce={() => {}}
                  onChange={set}
                />
              </Show>
            </span>
          </div>
        );
      })()}
    </Show>
  );
}

/**
 * Mounts a live, editable property stamp inside an Excalidraw embeddable host.
 * Returns a dispose function.
 */
export function mountPropertyStamp(
  host: HTMLElement,
  services: CoreServices,
  noteId: string,
  propertyId: string,
) {
  return render(
    () => (
      <ServicesContext value={services}>
        <PreviewContext value={previewAppOf(services)}>
          <PropertyStamp noteId={noteId} propertyId={propertyId} />
        </PreviewContext>
      </ServicesContext>
    ),
    host,
  );
}

/**
 * Places a draggable live property stamp element onto the Excalidraw canvas.
 */
export function insertPropertyStamp(
  api: ExcalidrawImperativeAPI,
  propertyId: string,
  options?: { x?: number; y?: number; width?: number; height?: number },
) {
  const width = options?.width ?? defaultStampWidth;
  const height = options?.height ?? defaultStampHeight;
  const appState = api.getAppState();
  const zoom = appState.zoom.value || 1;
  const centerX = -appState.scrollX + appState.width / (2 * zoom);
  const centerY = -appState.scrollY + appState.height / (2 * zoom);
  const x = options?.x ?? Math.round(centerX - width / 2);
  const y = options?.y ?? Math.round(centerY - height / 2);

  const [created] = restoreElements(
    [
      newEmbeddableElement({
        type: "embeddable",
        x,
        y,
        width,
        height,
        link: propertyStampLink(propertyId),
        strokeColor: "transparent",
        backgroundColor: "transparent",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
      }),
    ],
    null,
    { refreshDimensions: false },
  );
  if (!created) throw new Error("Failed to create property stamp element.");

  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), created],
    appState: {
      selectedElementIds: { [created.id]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return created;
}

/**
 * Finds existing property stamp elements on the canvas.
 */
export function findPropertyStamps(api: ExcalidrawImperativeAPI) {
  return api
    .getSceneElements()
    .filter(
      (el) =>
        el.type === "embeddable" &&
        !el.isDeleted &&
        parsePropertyStampLink(el.link) !== null,
    );
}

/**
 * Places stamps for the note's set editable properties that aren't already on
 * the canvas. Arranges them in a tidy row above existing content or near the
 * viewport center.
 */
export function insertSetPropertyStamps(
  api: ExcalidrawImperativeAPI,
  properties: PropertyCatalog,
  note: Note,
) {
  const existing = findPropertyStamps(api);
  const existingIds = new Set(
    existing
      .map((el) => parsePropertyStampLink(el.link))
      .filter((id): id is string => !!id),
  );
  const toPlace = properties
    .visible()
    .filter(({ property }) => {
      if (property.access !== "editable" || existingIds.has(property.id)) {
        return false;
      }
      const value = properties.read(note, property.id);
      const spec = properties.spec(property.type.id);
      return value !== undefined && !(spec?.isEmpty?.(value) ?? isEmptyValue(value));
    })
    .map(({ property }) => property.id);

  if (!toPlace.length) {
    if (existing.length) {
      api.scrollToContent(existing, { animate: true });
    }
    return existing;
  }

  const gap = 12;
  const maxPerRow = 3;
  const live = api.getSceneElements();
  let originX: number;
  let originY: number;
  if (live.length) {
    const [minX, minY] = getCommonBounds(live);
    originX = Math.round(minX);
    originY = Math.round(minY - defaultStampHeight - 28);
  } else {
    const appState = api.getAppState();
    const zoom = appState.zoom.value || 1;
    const cols = Math.min(toPlace.length, maxPerRow);
    const totalW = cols * defaultStampWidth + (cols - 1) * gap;
    originX = Math.round(-appState.scrollX + appState.width / (2 * zoom) - totalW / 2);
    originY = Math.round(-appState.scrollY + appState.height / (2 * zoom) - defaultStampHeight / 2);
  }

  const drafts = toPlace.map((propertyId, index) => {
    const col = index % maxPerRow;
    const row = Math.floor(index / maxPerRow);
    return newEmbeddableElement({
      type: "embeddable",
      x: originX + col * (defaultStampWidth + gap),
      y: originY + row * (defaultStampHeight + gap),
      width: defaultStampWidth,
      height: defaultStampHeight,
      link: propertyStampLink(propertyId),
      strokeColor: "transparent",
      backgroundColor: "transparent",
      strokeWidth: 1,
      roughness: 0,
      roundness: { type: 3 },
    });
  });

  const created = restoreElements(drafts, null, { refreshDimensions: false });
  if (!created.length) return [];

  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...created],
    appState: {
      selectedElementIds: Object.fromEntries(created.map((el) => [el.id, true])),
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent(created, { animate: true });
  return created;
}
