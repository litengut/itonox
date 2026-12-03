import type { ExcalidrawImperativeAPI } from "../../../types";
import { useSubtype, initSubtype } from "../";
import { getMathSubtypeRecord } from "./types";
import { prepareMathSubtype } from "./implementation";

declare global {
  module SREfeature {
    function custom(locale: string): Promise<string>;
  }
}

// The main hook to use the MathJax subtype (for React components)
export const useMathSubtype = (api: ExcalidrawImperativeAPI | null) => {
  useSubtype(api, getMathSubtypeRecord(), prepareMathSubtype);
};

/**
 * Imperative (non-hook) version of `useMathSubtype`.
 * Call once when ExcalidrawImperativeAPI becomes available.
 * Use this in non-React contexts (e.g. Obsidian plugin's excalidrawAPI callback).
 */
export const initMathSubtype = (api: ExcalidrawImperativeAPI) => {
  initSubtype(api, getMathSubtypeRecord(), prepareMathSubtype);
};
