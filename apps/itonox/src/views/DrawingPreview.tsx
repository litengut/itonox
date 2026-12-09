/** @jsxImportSource @solidjs/web */
import { exportToBlob } from "@excalidraw/excalidraw";
import { getVisibleElements } from "@excalidraw/element";
import { PenLine } from "lucide";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import type { Note } from "../notes";
import { Icon } from "../ui/Icon";

/**
 * Longest side of a thumbnail, in device pixels. Cards are at most ~450 CSS
 * pixels wide and previews 150 tall, so this stays sharp on a 2x display.
 */
const thumbnailSize = 720;

/**
 * Exports run one after another: scrolling through a big library would
 * otherwise start dozens at once and stall the page.
 */
let exportQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = exportQueue.then(task, task);
  exportQueue = run.catch(() => undefined);
  return run;
}

/** What a thumbnail shows: each element's version, the images, the theme. */
function previewKey(
  elements: readonly { id: string; version: number }[],
  files: Note["files"],
  dark: boolean,
) {
  const parts = elements.map(({ id, version }) => `${id}:${version}`);
  return `${dark}|${Object.keys(files ?? {}).join(",")}|${parts.join(",")}`;
}

/**
 * A lazily rendered thumbnail of a canvas. Exports once the frame nears the
 * viewport, and again when the drawing or the appearance changes.
 *
 * The thumbnail is a small bitmap, not an SVG: an SVG keeps every pasted
 * photo at full resolution, so a grid of them made the GPU re-rasterize
 * megabytes of images while scrolling, which stuttered and left stale tiles
 * painted over neighbouring cards.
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

  // The export behind the current image. Notes are new objects after many
  // unrelated changes (a save elsewhere, a space switch), so the effect below
  // compares what the drawing contains and keeps the image when nothing did.
  let shownKey: string | undefined;
  let shownUrl: string | undefined;
  onCleanup(() => {
    if (shownUrl) URL.revokeObjectURL(shownUrl);
  });

  createEffect(
    () => ({
      elements: props.elements,
      files: props.files,
      dark: props.dark,
    }),
    ({ elements, files, dark }) => {
      const visible = getVisibleElements(elements);
      if (!visible.length) return;
      const key = previewKey(visible, files, dark);
      if (key === shownKey) return;
      let disposed = false;
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          void enqueue(async () => {
            if (disposed) return;
            const blob = await exportToBlob({
              elements: visible,
              files,
              maxWidthOrHeight: thumbnailSize,
              mimeType: "image/webp",
              quality: 0.85,
              appState: { exportBackground: false, exportWithDarkMode: dark },
            });
            if (disposed) return;
            const previous = shownUrl;
            shownKey = key;
            shownUrl = URL.createObjectURL(blob);
            setFailed(false);
            setImage(shownUrl);
            if (previous) URL.revokeObjectURL(previous);
          }).catch(() => {
            if (!disposed) setFailed(true);
          });
        },
        { rootMargin: "150px" },
      );
      observer.observe(frame);
      return () => {
        disposed = true;
        observer.disconnect();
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
            decoding="async"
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
