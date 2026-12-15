/** @jsxImportSource @solidjs/web */
import { Star } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { noteTitle } from "@itonox/core/notes";
import { Icon } from "@itonox/ui/Icon";
import { tabMime } from "@itonox/ui/dragMime";
import { noteIcon } from "./TabRow";
import { useSidebar } from "../state";

/**
 * Essentials: tiles pinned above the space pages, shared by every space.
 * Drop a dragged tab here to add it.
 */
export function Essentials() {
  const app = useApp();
  const state = useSidebar();
  const canDrop = () => {
    const dragged = state.draggedTab();
    return !!dragged && !app.essentials().some((note) => note.id === dragged);
  };
  const visible = () => app.essentials().length > 0 || canDrop();

  return (
    <Show when={visible()}>
      <section
        class="essentials"
        aria-label="Essentials"
        data-drop-target={state.dropTarget() === "essentials" ? "" : undefined}
        data-empty={app.essentials().length ? undefined : ""}
        onDragOver={(event) => {
          if (!canDrop()) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
          state.setDropTarget("essentials");
        }}
        onDragLeave={(event) => state.leaveDropTarget(event)}
        onDrop={(event) => {
          const dragged = state.draggedTab();
          if (!dragged || !canDrop()) return;
          event.preventDefault();
          app.toggleEssential(dragged);
          state.endDrag();
        }}
      >
        <For each={app.essentials()} keyed={(note) => note.id}>
          {(note) => (
            <button
              type="button"
              class="tile"
              data-sidebar-note={note().id}
              data-essential=""
              data-active={app.active() === note().id ? "" : undefined}
              aria-current={app.active() === note().id ? "page" : undefined}
              aria-label={noteTitle(note())}
              title={noteTitle(note())}
              draggable="true"
              onClick={() => app.open(note().id)}
              onDragStart={(event) => {
                event.dataTransfer?.setData(tabMime, note().id);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
                state.setDraggedTab(note().id);
              }}
              onDragEnd={() => state.endDrag()}
            >
              <Icon icon={noteIcon(note())} size={17} />
            </button>
          )}
        </For>
        <Show when={!app.essentials().length}>
          <div class="drop-hint">
            <Icon icon={Star} size={13} />
            Drop to add to Essentials
          </div>
        </Show>
      </section>
    </Show>
  );
}
