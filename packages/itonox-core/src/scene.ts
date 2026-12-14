import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";

export type ActiveScene = {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  background: string;
};
