// Loads Excalidraw: import this on demand, not from an extension's entry.
import { CaptureUpdateAction, getCommonBounds, newEmbeddableElement } from "@excalidraw/element";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { interactiveEmbedLink } from "./embed";

/**
 * Inserts an Excalidraw embeddable element pointing to an interactive note.
 * Single undo step; places beside existing content or centered in the view.
 */
export function insertInteractiveEmbed(
  api: ExcalidrawImperativeAPI,
  interactiveNoteId: string,
  options?: { x?: number; y?: number; width?: number; height?: number },
) {
  const width = options?.width ?? 480;
  const height = options?.height ?? 360;
  const appState = api.getAppState();
  const live = api.getSceneElements();
  let x = options?.x;
  let y = options?.y;
  if (x === undefined || y === undefined) {
    if (live.length) {
      const [, minY, maxX] = getCommonBounds(live);
      if (x === undefined) x = Math.round(maxX + 80);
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
        link: interactiveEmbedLink(interactiveNoteId),
        strokeColor: "#868e96",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
      }),
    ],
    null,
    { refreshDimensions: false },
  );
  if (!created) throw new Error("Failed to create embeddable element.");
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
