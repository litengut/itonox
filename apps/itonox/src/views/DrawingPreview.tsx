/** @jsxImportSource @solidjs/web */
import { exportToSvg } from "@excalidraw/excalidraw";
import { getVisibleElements } from "@excalidraw/element";
import { PenLine } from "lucide";
import { createEffect, createSignal, Show } from "solid-js";
import type { Note } from "../notes";
import { Icon } from "../ui/Icon";

/**
 * A lazily rendered SVG thumbnail of a canvas. Exports once the frame nears
 * the viewport, and again when the drawing or the appearance changes.
 */
export function DrawingPreview(props: {
  elements: Note["elements"];
  files: Note["files"];
  dark: boolean;
}) {
  let frame!: HTMLDivElement;
  const [image, setImage] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  const empty = () => !getVisibleElements(props.elements).length;

  createEffect(
    () => ({
      elements: props.elements,
      files: props.files,
      dark: props.dark,
    }),
    ({ elements, files, dark }) => {
      const visible = getVisibleElements(elements);
      if (!visible.length) return;
      let disposed = false;
      let url: string | undefined;
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          void (async () => {
            const svg = await exportToSvg({
              elements: visible,
              files,
              appState: { exportBackground: false, exportWithDarkMode: dark },
            });
            if (disposed) return;
            url = URL.createObjectURL(
              new Blob([svg.outerHTML], { type: "image/svg+xml" }),
            );
            setFailed(false);
            setImage(url);
          })().catch(() => {
            if (!disposed) setFailed(true);
          });
        },
        { rootMargin: "150px" },
      );
      observer.observe(frame);
      return () => {
        disposed = true;
        observer.disconnect();
        if (url) URL.revokeObjectURL(url);
      };
    },
  );

  return (
    <div ref={frame} class="drawing-preview">
      <Show
        when={image()}
        fallback={
          <span>
            <Icon icon={PenLine} size={16} />
            {empty()
              ? "Empty canvas"
              : failed()
                ? "Preview unavailable"
                : "Loading drawing…"}
          </span>
        }
      >
        {(src) => (
          <img
            src={src()}
            alt=""
            draggable={false}
            onError={() => {
              setImage(undefined);
              setFailed(true);
            }}
          />
        )}
      </Show>
    </div>
  );
}
