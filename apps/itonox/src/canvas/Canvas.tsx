/** @jsxImportSource @solidjs/web */
import { createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createEffect, createMemo, onSettled } from "solid-js";
import { useApp } from "../app/context";
import { shortcutLabel } from "../ui/Kbd";
import { CanvasIsland } from "./CanvasIsland.react";
import "./canvas.css";

/**
 * The active canvas note: mounts the React Excalidraw island into a div,
 * keeps it in sync with appearance and the Claude toggle, and remounts when
 * the shown note changes.
 */
export function Canvas() {
  const app = useApp();
  let host!: HTMLDivElement;
  let root: Root | undefined;
  let mountedId: string | undefined;
  // Tracks the note id only, so edits to the note don't remount the canvas.
  const noteId = createMemo(() => app.activeNote()?.id);

  const view = (id: string) => {
    const note = app.latestNotes().find((item) => item.id === id);
    if (!note) return null;
    return h(CanvasIsland, {
      note,
      appearance: app.appearance(),
      claudeOpen: app.showClaude(),
      claudeLabel: `Claude (${shortcutLabel("Shift+J")})`,
      onToggleClaude: () => app.setShowClaude(!app.showClaude()),
      onApi: (api) => {
        app.setCanvasApi(api);
        requestAnimationFrame(() => {
          if (mountedId === id) app.focusPendingElement(api);
        });
      },
      onChange: (elements, files) => app.onCanvasChange(id, elements, files),
    });
  };

  createEffect(
    () => ({
      id: noteId(),
      appearance: app.appearance(),
      claude: app.showClaude(),
    }),
    ({ id }) => {
      if (!id) return;
      if (root && mountedId !== id) {
        root.unmount();
        root = undefined;
        app.setCanvasApi(null);
      }
      if (!root) root = createRoot(host);
      mountedId = id;
      root.render(view(id));
    },
  );

  onSettled(() => () => {
    root?.unmount();
    root = undefined;
    mountedId = undefined;
    app.setCanvasApi(null);
  });

  return <div class="canvas-host" ref={host} />;
}
