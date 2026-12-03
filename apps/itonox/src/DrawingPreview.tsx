import { useEffect, useRef, useState } from "react";
import { PenLine } from "lucide-react";
import { exportToSvg } from "@excalidraw/excalidraw";
import { getVisibleElements } from "@excalidraw/element";
import {
  ensureSubtypesLoadedForElements,
  prepareSubtype,
} from "@excalidraw/excalidraw/element/subtypes";
import { prepareMathSubtype } from "@excalidraw/excalidraw/element/subtypes/mathjax/implementation";
import { getMathSubtypeRecord } from "@excalidraw/excalidraw/element/subtypes/mathjax/types";
import type { Note } from "./notes";

export function DrawingPreview({
  elements,
  files,
  dark,
}: Pick<Note, "elements" | "files"> & { dark: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<string>();
  const [placeholder, setPlaceholder] = useState(() =>
    getVisibleElements(elements).length ? "Loading drawing…" : "Empty canvas",
  );

  useEffect(() => {
    const node = frame.current;
    const visible = getVisibleElements(elements);
    if (!node || !visible.length) return;

    let disposed = false;
    let url: string | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        void (async () => {
          if (visible.some((element) => element.subtype === "math")) {
            prepareSubtype(getMathSubtypeRecord(), prepareMathSubtype);
          }
          await ensureSubtypesLoadedForElements(visible);
          if (disposed) return;
          const svg = await exportToSvg({
            elements: visible,
            files,
            appState: { exportBackground: false, exportWithDarkMode: dark },
          });
          if (disposed) return;
          url = URL.createObjectURL(
            new Blob([svg.outerHTML], { type: "image/svg+xml" }),
          );
          setImage(url);
        })().catch(() => {
          if (!disposed) setPlaceholder("Preview unavailable");
        });
      },
      { rootMargin: "150px" },
    );

    observer.observe(node);
    return () => {
      disposed = true;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [elements, files, dark]);

  return (
    <div ref={frame} className="drawing-preview">
      {image ? (
        <img
          src={image}
          alt=""
          draggable={false}
          onError={() => {
            setImage(undefined);
            setPlaceholder("Preview unavailable");
          }}
        />
      ) : (
        <span>
          <PenLine size={17} />
          {placeholder}
        </span>
      )}
    </div>
  );
}
