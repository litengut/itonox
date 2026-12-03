import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

const widthKey = "itonox-sidebar-width";
const minWidth = 180;
const maxWidth = 420;
const resizeStep = 16;

function clampWidth(width: number) {
  return Math.round(Math.max(minWidth, Math.min(maxWidth, width)));
}

export function ResizableNoteSidebar({
  visible,
  toolbar,
  children,
}: {
  visible: boolean;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(widthKey));
    return Number.isFinite(saved) && saved > 0
      ? clampWidth(saved)
      : Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));
  });
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(
    null,
  );

  useEffect(() => {
    localStorage.setItem(widthKey, String(width));
  }, [width]);

  return (
    <div
      className="note-sidebar-shell"
      data-collapsed={!visible || undefined}
      style={visible ? { flexBasis: width } : undefined}
    >
      {toolbar}
      <div className="note-sidebar-content">{children}</div>
      <div
        className="note-sidebar-resize"
        hidden={!visible}
        role="separator"
        tabIndex={0}
        aria-label="Resize notes sidebar"
        aria-controls="note-sidebar"
        aria-orientation="vertical"
        aria-valuemin={minWidth}
        aria-valuemax={maxWidth}
        aria-valuenow={width}
        aria-valuetext={`${width} pixels`}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            width,
          };
          event.preventDefault();
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (start?.pointerId !== event.pointerId) return;
          setWidth(clampWidth(start.width + event.clientX - start.x));
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.pointerId === event.pointerId) drag.current = null;
        }}
        onKeyDown={(event) => {
          const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (direction) {
            event.preventDefault();
            setWidth((current) => clampWidth(current + direction * resizeStep));
          } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            setWidth(event.key === "Home" ? minWidth : maxWidth);
          }
        }}
      />
    </div>
  );
}
