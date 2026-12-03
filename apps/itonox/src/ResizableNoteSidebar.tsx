import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
  createResizableController,
} from "@ui-sdk/react/resizable";

const widthKey = "itonox-sidebar-width";
const sidebarPanel = "note-sidebar-panel";

function initialWidth() {
  const saved = Number(localStorage.getItem(widthKey));
  return Number.isFinite(saved) && saved > 0
    ? Math.round(Math.max(180, Math.min(420, saved)))
    : Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));
}

export function ResizableNoteSidebar({
  visible,
  onVisibilityChange,
  syncing,
  sidebar,
  children,
}: {
  visible: boolean;
  onVisibilityChange: (visible: boolean) => void;
  syncing: boolean;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const [controller] = useState(createResizableController);
  const [width] = useState(initialWidth);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (visible) controller.expand(sidebarPanel);
    else controller.collapse(sidebarPanel);
  }, [controller, visible]);

  return (
    <Resizable
      className="workbench"
      inert={syncing}
      controller={controller}
      onLayoutCommit={(_, details) => {
        if (details.reason === "imperative") return;
        const expanded = !controller.isCollapsed(sidebarPanel);
        if (expanded && panel.current) {
          localStorage.setItem(widthKey, String(panel.current.offsetWidth));
        }
        onVisibilityChange(expanded);
      }}
    >
      <ResizablePanel
        ref={panel}
        id={sidebarPanel}
        className="note-sidebar-shell"
        data-collapsed={!visible || undefined}
        defaultSize={`${width}px`}
        minSize="180px"
        maxSize="420px"
        collapsedSize="48px"
        collapsible
      >
        <div className="note-sidebar-content">{sidebar}</div>
      </ResizablePanel>
      <ResizableHandle
        className="note-sidebar-resize"
        aria-label="Resize notes sidebar"
        disabled={!visible}
      />
      <ResizablePanel className="workbench-content">{children}</ResizablePanel>
    </Resizable>
  );
}
