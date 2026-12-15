import { toBrandedType } from "@excalidraw/common";
import { syncInvalidIndices } from "@excalidraw/element";
import type {
  NonDeletedExcalidrawElement,
  Ordered,
  OrderedExcalidrawElement,
  SceneElementsMap,
} from "@excalidraw/element/types";
import { getNormalizedZoom } from "@excalidraw/excalidraw/scene/normalize";
import type { SceneData } from "@excalidraw/excalidraw/types";
import type { CanvasApi } from "@itonox/agent/ui/canvasTools";

const isLive = (element: OrderedExcalidrawElement): element is Ordered<NonDeletedExcalidrawElement> =>
  !element.isDeleted;

/** Just enough of Excalidraw's imperative API for the canvas tools. */
export function fakeCanvas() {
  let elements: OrderedExcalidrawElement[] = [];
  let updates = 0;
  const api: CanvasApi = {
    getSceneElementsIncludingDeleted: () => elements,
    getSceneElements: () => elements.filter(isLive),
    getSceneElementsMapIncludingDeleted: () =>
      toBrandedType<SceneElementsMap>(new Map(elements.map((element) => [element.id, element]))),
    updateScene: ({ elements: next }: SceneData) => {
      if (next) elements = syncInvalidIndices(next);
      updates++;
    },
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      width: 1200,
      height: 800,
      zoom: { value: getNormalizedZoom(1) },
      viewBackgroundColor: "#ffffff",
      selectedElementIds: {},
      selectedGroupIds: {},
      editingGroupId: null,
    }),
    scrollToContent: () => {},
    addFiles: () => {},
    getFiles: () => ({}),
  };
  return {
    api,
    all: () => elements,
    live: () => elements.filter(isLive),
    get: (id: string) => elements.find((element) => element.id === id)!,
    updates: () => updates,
  };
}
