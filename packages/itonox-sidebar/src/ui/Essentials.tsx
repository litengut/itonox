/** @jsxImportSource @solidjs/web */
import { Star } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { Icon } from "@itonox/ui/Icon";
import { tabMime } from "@itonox/ui/dragMime";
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
    return !!dragged && !app.essentials().some((tab) => tab.key === dragged);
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
        <For each={app.essentials()} keyed={(tab) => tab.key}>
          {(tab) => (
            <button
              type="button"
              class="tile"
              data-sidebar-note={tab().key}
              data-essential=""
              data-active={app.active() === tab().key ? "" : undefined}
              aria-current={app.active() === tab().key ? "page" : undefined}
              aria-label={tab().title}
              title={tab().title}
              draggable="true"
              onClick={() => app.open(tab().key)}
              onDragStart={(event) => {
                const current = tab();
                if (current.ref.type === "note")
                  event.dataTransfer?.setData(tabMime, current.ref.id);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
                state.setDraggedTab(current.key);
              }}
              onDragEnd={() => state.endDrag()}
            >
              <Icon icon={tab().icon} size={17} />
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
