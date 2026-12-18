import React, { useEffect, useLayoutEffect, useRef } from "react";

import { isShallowEqual } from "@excalidraw/common";

import type {
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "@excalidraw/element/types";

import { isRenderThrottlingEnabled } from "../../reactUtils";
import {
  renderStaticScene,
  renderStaticSceneThrottled,
} from "../../renderer/staticScene";

import type {
  RenderableElementsMap,
  StaticCanvasRenderConfig,
} from "../../scene/types";
import type { AppState, StaticCanvasAppState } from "../../types";
import type { RoughCanvas } from "roughjs/bin/canvas";

type StaticCanvasProps = {
  canvas: HTMLCanvasElement;
  rc: RoughCanvas;
  elementsMap: RenderableElementsMap;
  allElementsMap: NonDeletedSceneElementsMap;
  visibleElements: readonly NonDeletedExcalidrawElement[];
  sceneNonce: number | undefined;
  selectionNonce: number | undefined;
  scale: number;
  appState: StaticCanvasAppState;
  renderConfig: StaticCanvasRenderConfig;
};

const StaticCanvas = (props: StaticCanvasProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const isComponentMounted = useRef(false);
  const bufferSizeRef = useRef<{
    width: number;
    height: number;
    scale: number;
  } | null>(null);
  const lastOffsetRef = useRef<{ left: number; top: number } | null>(null);
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;
  const shrinkTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (shrinkTimerRef.current !== null) {
        window.clearTimeout(shrinkTimerRef.current);
        shrinkTimerRef.current = null;
      }
    },
    [],
  );

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    const canvas = props.canvas;

    if (!isComponentMounted.current) {
      isComponentMounted.current = true;

      wrapper.replaceChildren(canvas);
      canvas.classList.add("excalidraw__canvas", "static");
    }

    const targetWidth = props.appState.width;
    const targetHeight = props.appState.height;
    const prevBuffer = bufferSizeRef.current;
    const needsGrow =
      !prevBuffer ||
      targetWidth > prevBuffer.width ||
      targetHeight > prevBuffer.height ||
      props.scale !== prevBuffer.scale;

    if (needsGrow) {
      // On subsequent grows (e.g. expanding the canvas during a sidebar drag),
      // allocate with horizontal headroom so the backing buffer reallocates at
      // most once instead of every frame.
      const nextWidth = prevBuffer
        ? Math.max(targetWidth, window.innerWidth)
        : targetWidth;
      const nextHeight = prevBuffer
        ? Math.max(targetHeight, prevBuffer.height)
        : targetHeight;
      bufferSizeRef.current = {
        width: nextWidth,
        height: nextHeight,
        scale: props.scale,
      };
      canvas.style.width = `${nextWidth}px`;
      canvas.style.height = `${nextHeight}px`;
      canvas.width = nextWidth * props.scale;
      canvas.height = nextHeight * props.scale;
      renderStaticSceneThrottled.cancel();
    }

    // If the backing buffer is larger than the visible viewport (because we
    // avoided reallocating mid-resize), trim it back once resizing settles.
    const curBuffer = bufferSizeRef.current;
    if (
      curBuffer &&
      (curBuffer.width !== targetWidth || curBuffer.height !== targetHeight)
    ) {
      if (shrinkTimerRef.current !== null) {
        window.clearTimeout(shrinkTimerRef.current);
      }
      shrinkTimerRef.current = window.setTimeout(() => {
        shrinkTimerRef.current = null;
        const latest = latestPropsRef.current;
        const w = latest.appState.width;
        const h = latest.appState.height;
        const buf = bufferSizeRef.current;
        if (
          !buf ||
          (buf.width === w && buf.height === h && buf.scale === latest.scale)
        ) {
          return;
        }
        bufferSizeRef.current = { width: w, height: h, scale: latest.scale };
        latest.canvas.style.width = `${w}px`;
        latest.canvas.style.height = `${h}px`;
        latest.canvas.width = w * latest.scale;
        latest.canvas.height = h * latest.scale;
        renderStaticSceneThrottled.cancel();
        renderStaticScene(
          {
            canvas: latest.canvas,
            rc: latest.rc,
            scale: latest.scale,
            elementsMap: latest.elementsMap,
            allElementsMap: latest.allElementsMap,
            visibleElements: latest.visibleElements,
            appState: latest.appState,
            renderConfig: latest.renderConfig,
          },
          false,
        );
      }, 200);
    }

    const prevOffset = lastOffsetRef.current;
    const offsetChanged =
      !prevOffset ||
      prevOffset.left !== props.appState.offsetLeft ||
      prevOffset.top !== props.appState.offsetTop;
    if (offsetChanged) {
      lastOffsetRef.current = {
        left: props.appState.offsetLeft,
        top: props.appState.offsetTop,
      };
      renderStaticSceneThrottled.cancel();
    }

    renderStaticScene(
      {
        canvas,
        rc: props.rc,
        scale: props.scale,
        elementsMap: props.elementsMap,
        allElementsMap: props.allElementsMap,
        visibleElements: props.visibleElements,
        appState: props.appState,
        renderConfig: props.renderConfig,
      },
      needsGrow || offsetChanged ? false : isRenderThrottlingEnabled(),
    );
  });

  return <div className="excalidraw__canvas-wrapper" ref={wrapperRef} />;
};

const getRelevantAppStateProps = (appState: AppState): StaticCanvasAppState => {
  const relevantAppStateProps = {
    zoom: appState.zoom,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
    width: appState.width,
    height: appState.height,
    viewModeEnabled: appState.viewModeEnabled,
    openDialog: appState.openDialog,
    hoveredElementIds: appState.hoveredElementIds,
    offsetLeft: appState.offsetLeft,
    offsetTop: appState.offsetTop,
    theme: appState.theme,
    shouldCacheIgnoreZoom: appState.shouldCacheIgnoreZoom,
    viewBackgroundColor: appState.viewBackgroundColor,
    showBackgroundDots: appState.showBackgroundDots,
    exportScale: appState.exportScale,
    selectedElementsAreBeingDragged: appState.selectedElementsAreBeingDragged,
    gridSize: appState.gridSize,
    gridStep: appState.gridStep,
    frameRendering: appState.frameRendering,
    selectedElementIds: appState.selectedElementIds,
    frameToHighlight: appState.frameToHighlight,
    editingGroupId: appState.editingGroupId,
    currentHoveredFontFamily: appState.currentHoveredFontFamily,
    croppingElementId: appState.croppingElementId,
    linkOpacity: appState.linkOpacity, //zsviczian
    gridColor: appState.gridColor, //zsviczian
    gridDirection: appState.gridDirection, //zsviczian
    frameColor: appState.frameColor, //zsviczian
    suggestedBinding: appState.suggestedBinding,
  };

  return relevantAppStateProps;
};

const areEqual = (
  prevProps: StaticCanvasProps,
  nextProps: StaticCanvasProps,
) => {
  if (
    prevProps.sceneNonce !== nextProps.sceneNonce ||
    prevProps.scale !== nextProps.scale ||
    // we need to memoize on elementsMap because they may have renewed
    // even if sceneNonce didn't change (e.g. we filter elements out based
    // on appState)
    prevProps.elementsMap !== nextProps.elementsMap ||
    prevProps.visibleElements !== nextProps.visibleElements
  ) {
    return false;
  }

  return (
    isShallowEqual(
      // asserting AppState because we're being passed the whole AppState
      // but resolve to only the StaticCanvas-relevant props
      getRelevantAppStateProps(prevProps.appState as AppState),
      getRelevantAppStateProps(nextProps.appState as AppState),
    ) && isShallowEqual(prevProps.renderConfig, nextProps.renderConfig)
  );
};

export default React.memo(StaticCanvas, areEqual);
