/** @jsxImportSource @solidjs/web */
import { Star } from "lucide";
import { For, Show } from "solid-js";
import { Icon } from "@nox/ui/Icon";
import { tabMime } from "@nox/ui/dragMime";
import { useSidebar } from "../state";
import { useServices } from "@nox/core/extensions";

/**
 * Essentials: tiles pinned above the space pages, shared by every space.
 * Drop a dragged tab here to add it.
 */
export function Essentials() {
  const { spaces } = useServices();
  const state = useSidebar();
  const canDrop = () => {
    const dragged = state.draggedTab();
    return !!dragged && !spaces.essentials().some((tab) => tab.key === dragged);
  };
  const visible = () => spaces.essentials().length > 0 || canDrop();

  return (
    <Show when={visible()}>
      <section
        class="essentials"
        aria-label="Essentials"
        data-drop-target={state.dropTarget() === "essentials" ? "" : undefined}
        data-empty={spaces.essentials().length ? undefined : ""}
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
          spaces.toggleEssential(dragged);
          state.endDrag();
        }}
      >
        <For each={spaces.essentials()} keyed={(tab) => tab.key}>
          {(tab) => (
            <button
              type="button"
              class="tile"
              data-sidebar-note={tab().key}
              data-essential=""
              data-active={spaces.activeKey() === tab().key ? "" : undefined}
              aria-current={spaces.activeKey() === tab().key ? "page" : undefined}
              aria-label={tab().title}
              title={tab().title}
              draggable="true"
              onClick={() => spaces.open(tab().ref)}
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
        <Show when={!spaces.essentials().length}>
          <div class="drop-hint">
            <Icon icon={Star} size={13} />
            Drop to add to Essentials
          </div>
        </Show>
      </section>
    </Show>
  );
}
