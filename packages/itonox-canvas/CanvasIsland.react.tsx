/** @jsxImportSource react */
import {
  Excalidraw,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawElement,
  ExcalidrawEmbeddableElement,
  NonDeleted,
} from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  UIOptions,
} from "@excalidraw/excalidraw/types";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import "@excalidraw/excalidraw/css/styles.scss";
import { canvasViewport, rememberCanvasViewport } from "@itonox/core/session";
import { parseInteractiveEmbedLink } from "@itonox/interactive/renderer/embed";
import { isPropertiesCardLink } from "./propertiesCard";
import { parsePropertyStampLink } from "./propertyStamp";

export type CanvasIslandNote = {
  id: string;
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
};

const CANVAS_UI_OPTIONS: UIOptions = {
  getFormFactor: () => "desktop",
  desktopUIMode: "full",
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    toggleTheme: false,
  },
};

const SolidEmbedHost = memo(function SolidEmbedHost({
  id,
  mount,
}: {
  id: string;
  mount: (host: HTMLElement, id: string) => () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef(mount);
  mountRef.current = mount;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return mountRef.current(host, id);
  }, [id]);

  return (
    <div
      ref={hostRef}
      className="excalidraw__embeddable"
      style={{ width: "100%", height: "100%" }}
      onKeyDown={(event) => {
        // Keep typing inside the embedded component from triggering Excalidraw shortcuts.
        event.stopPropagation();
      }}
      onWheel={(event) => {
        event.stopPropagation();
      }}
    />
  );
});

const validateEmbeddable = (link: string) =>
  parseInteractiveEmbedLink(link) ||
  isPropertiesCardLink(link) ||
  parsePropertyStampLink(link)
    ? true
    : undefined;

/**
 * One mounted Excalidraw instance, kept alive in the canvas pool so switching
 * spaces or tabs is a pure visibility flip with zero React re-renders, zero
 * toolbar teardown, and zero canvas redraws. Inactive slots are `inert` and
 * blurred, and Excalidraw's own copy/cut/paste listeners guard on
 * `document.activeElement` being inside the container.
 */
export function CanvasIsland({
  note,
  appearance,
  viewModeEnabled,
  onApi,
  onChange,
  mountInteractiveEmbed,
  mountPropertiesCard,
  mountPropertyStamp,
}: {
  note: CanvasIslandNote;
  appearance: "light" | "dark";
  viewModeEnabled: boolean;
  onApi: (api: ExcalidrawImperativeAPI) => void;
  onChange: (
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
  mountInteractiveEmbed: (host: HTMLElement, noteId: string) => () => void;
  mountPropertiesCard: (host: HTMLElement) => () => void;
  mountPropertyStamp: (host: HTMLElement, propertyId: string) => () => void;
}) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [initialData] = useState(() => {
    // After a page reload, reopen at the viewport the canvas was left at.
    const viewport = canvasViewport(note.id);
    return {
      elements: structuredClone(note.elements) as ExcalidrawElement[],
      files: { ...note.files },
      scrollToContent: !viewport,
      appState: {
        viewBackgroundColor: viewport?.viewBackgroundColor ?? "#ffffffe6",
        showBackgroundDots: viewport?.showBackgroundDots ?? false,
        ...(viewport && {
          scrollX: viewport.scrollX,
          scrollY: viewport.scrollY,
          zoom: { value: viewport.zoom as AppState["zoom"]["value"] },
        }),
      },
    };
  });

  const onApiRef = useRef(onApi);
  onApiRef.current = onApi;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const handleApi = useCallback((instance: ExcalidrawImperativeAPI) => {
    setApi(instance);
    onApiRef.current(instance);
  }, []);

  const noteId = note.id;
  const handleChange = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      rememberCanvasViewport(noteId, {
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        zoom: appState.zoom.value,
        viewBackgroundColor: appState.viewBackgroundColor,
        showBackgroundDots: appState.showBackgroundDots,
      });
      onChangeRef.current(elements, files);
    },
    [noteId],
  );

  const mountEmbedRef = useRef(mountInteractiveEmbed);
  mountEmbedRef.current = mountInteractiveEmbed;
  const mountEmbed = useCallback(
    (host: HTMLElement, id: string) => mountEmbedRef.current(host, id),
    [],
  );

  const mountCardRef = useRef(mountPropertiesCard);
  mountCardRef.current = mountPropertiesCard;
  const mountCard = useCallback(
    (host: HTMLElement) => mountCardRef.current(host),
    [],
  );

  const mountStampRef = useRef(mountPropertyStamp);
  mountStampRef.current = mountPropertyStamp;
  const mountStamp = useCallback(
    (host: HTMLElement, propertyId: string) =>
      mountStampRef.current(host, propertyId),
    [],
  );

  const renderEmbeddable = useCallback(
    (element: NonDeleted<ExcalidrawEmbeddableElement>) => {
      const embeddedId = parseInteractiveEmbedLink(element.link);
      if (embeddedId) {
        return <SolidEmbedHost id={embeddedId} mount={mountEmbed} />;
      }
      if (isPropertiesCardLink(element.link)) {
        return <SolidEmbedHost id={noteId} mount={mountCard} />;
      }
      const propertyId = parsePropertyStampLink(element.link);
      if (propertyId) {
        return <SolidEmbedHost id={propertyId} mount={mountStamp} />;
      }
      return null;
    },
    [mountEmbed, mountCard, mountStamp, noteId],
  );

  useMathSubtype(api);

  return (
    <Excalidraw
      theme={appearance}
      viewModeEnabled={viewModeEnabled}
      initialData={initialData}
      excalidrawAPI={handleApi}
      onChange={handleChange}
      validateEmbeddable={validateEmbeddable}
      renderEmbeddable={renderEmbeddable}
      UIOptions={CANVAS_UI_OPTIONS}
    />
  );
}
