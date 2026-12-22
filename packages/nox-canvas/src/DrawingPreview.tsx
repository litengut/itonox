/** @jsxImportSource @solidjs/web */
import { PenLine } from "lucide";
import { createEffect, createSignal, Show } from "solid-js";
import type { CanvasData } from "./data";
import { Icon } from "@nox/ui/Icon";
import { cachedPreview, loadPreview, prioritize, previewHash } from "./previewCache";

/**
 * Longest side of a thumbnail, in device pixels. Cards are at most ~450 CSS
 * pixels wide and previews 150 tall, so this stays sharp on a 2x display.
 */
const thumbnailSize = 720;

/**
 * The elements that show something: not deleted and not an accidental click.
 * Follows Excalidraw's `getVisibleElements`, which would load all of it.
 */
function visibleElements(elements: CanvasData["elements"]) {
  return elements.filter((element) => {
    if (element.isDeleted) return false;
    const collapsed =
      Math.abs(element.width) < 0.1 && Math.abs(element.height) < 0.1;
    if ("points" in element)
      return element.points.length > 2 ||
        (element.points.length === 2 && !(element.type === "arrow" && collapsed));
    return element.width !== 0 || element.height !== 0;
  });
}

/** What a thumbnail shows: each element's version, the images, the theme. */
function previewKey(
  elements: readonly { id: string; version: number }[],
  files: CanvasData["files"],
  dark: boolean,
) {
  const parts = elements.map(({ id, version }) => `${id}:${version}`);
  return `${dark}|${Object.keys(files ?? {}).join(",")}|${parts.join(",")}`;
}

/**
 * A thumbnail of a canvas, from the preview cache (see previewCache.ts):
 * instant when it was made before, otherwise generated ahead of scrolling.
 *
 * The thumbnail is a small bitmap, not an SVG: an SVG keeps every pasted
 * photo at full resolution, so a grid of them made the GPU re-rasterize
 * megabytes of images while scrolling, which stuttered and left stale tiles
 * painted over neighbouring cards.
 */
export function DrawingPreview(props: {
  elements: CanvasData["elements"];
  files: CanvasData["files"];
  dark: boolean;
}) {
  let frame!: HTMLDivElement;
  const [image, setImage] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  const empty = () => !visibleElements(props.elements).length;

  let shownHash: string | undefined;

  createEffect(
    () => ({
      elements: props.elements,
      files: props.files,
      dark: props.dark,
    }),
    ({ elements, files, dark }) => {
      const visible = visibleElements(elements);
      if (!visible.length) return;
      // Notes are new objects after many unrelated changes (a save elsewhere,
      // a space switch), so compare what the drawing contains.
      const hash = previewHash(previewKey(visible, files, dark));
      if (hash === shownHash) return;
      const cached = cachedPreview(hash);
      if (cached) {
        shownHash = hash;
        setFailed(false);
        setImage(cached);
        return;
      }
      let disposed = false;
      const render = async () => {
        const { exportToBlob } = await import("@excalidraw/excalidraw");
        return exportToBlob({
          elements: visible,
          files,
          maxWidthOrHeight: thumbnailSize,
          mimeType: "image/webp",
          quality: 0.85,
          appState: { exportBackground: false, exportWithDarkMode: dark },
        });
      };
      void loadPreview(hash, render, false)
        .then(async (url) => {
          // Swap in the new image only once it's decoded, so it appears
          // whole instead of flashing blank while it loads.
          const decoded = new Image();
          decoded.src = url;
          await decoded.decode().catch(() => {});
          if (disposed) return;
          shownHash = hash;
          setFailed(false);
          setImage(url);
        })
        .catch(() => {
          if (!disposed) setFailed(true);
        });
      // Cards within a screen of the viewport jump the preloading queue.
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          prioritize(hash);
        },
        { rootMargin: "100% 0px" },
      );
      observer.observe(frame);
      return () => {
        disposed = true;
        observer.disconnect();
      };
    },
  );

  return (
    <div
      ref={frame}
      class="box-border grid h-[150px] place-items-center overflow-hidden p-2.5 text-[12px] text-surface-muted"
    >
      <Show
        when={image()}
        fallback={
          <Show when={empty() || failed()}>
            <span class="inline-flex items-center gap-1.5">
              <Icon icon={PenLine} size={16} />
              {empty() ? "Empty canvas" : "Preview unavailable"}
            </span>
          </Show>
        }
      >
        {(src) => (
          <img
            class="size-full min-h-0 object-contain select-none"
            src={src()}
            alt=""
            decoding="async"
            draggable={false}
            onError={() => {
              shownHash = undefined;
              setImage(undefined);
              setFailed(true);
            }}
          />
        )}
      </Show>
    </div>
  );
}
