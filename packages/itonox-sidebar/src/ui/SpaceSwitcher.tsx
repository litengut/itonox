/** @jsxImportSource @solidjs/web */
import { createSignal, For } from "solid-js";
import { useApp } from "@itonox/core/context";
import { Icon } from "@itonox/ui/Icon";
import { spaceIconNodes } from "../model";
import { useSidebar } from "../state";

const spaceMime = "application/x-itonox-space";

/**
 * The spaces as a row of icons, like Zen's workspace dots. Click to switch
 * (the pages slide), right-click for the space menu, drag to reorder.
 */
export function SpaceSwitcher(props: { onPickSpace?: (id: string) => void }) {
  const app = useApp();
  const state = useSidebar();
  const [dragged, setDragged] = createSignal<string | null>(null);
  const [insert, setInsert] = createSignal<string | null>(null);

  const after = (event: DragEvent) => {
    const { left, top, width, height } = (
      event.currentTarget as HTMLElement
    ).getBoundingClientRect();
    // The collapsed rail stacks the switcher vertically.
    return state.railShown()
      ? event.clientY >= top + height / 2
      : event.clientX >= left + width / 2;
  };

  return (
    <div class="switcher" role="tablist" aria-label="Spaces">
      <For each={app.spaces()} keyed={(space) => space.id}>
        {(space) => (
          <button
            type="button"
            role="tab"
            class="switcher-item"
            data-sidebar-space={space().id}
            data-active={space().id === app.activeSpace().id ? "" : undefined}
            data-dragging={dragged() === space().id ? "" : undefined}
            data-insert={
              insert()?.startsWith(`before:${space().id}`)
                ? "before"
                : insert()?.startsWith(`after:${space().id}`)
                  ? "after"
                  : undefined
            }
            aria-selected={space().id === app.activeSpace().id ? "true" : "false"}
            aria-label={space().name}
            title={space().name}
            draggable="true"
            onClick={() =>
              props.onPickSpace
                ? props.onPickSpace(space().id)
                : app.switchSpace(space().id)
            }
            onDragStart={(event) => {
              event.dataTransfer?.setData(spaceMime, space().id);
              if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
              setDragged(space().id);
            }}
            onDragEnd={() => {
              setDragged(null);
              setInsert(null);
            }}
            onDragOver={(event) => {
              const source = dragged();
              if (!source || source === space().id) return;
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
              setInsert(`${after(event) ? "after" : "before"}:${space().id}`);
            }}
            onDragLeave={() => setInsert(null)}
            onDrop={(event) => {
              const source = dragged();
              if (!source || source === space().id) return;
              event.preventDefault();
              app.moveSpace(source, space().id, after(event));
              setDragged(null);
              setInsert(null);
            }}
          >
            <Icon icon={spaceIconNodes[space().icon]} size={15} />
          </button>
        )}
      </For>
    </div>
  );
}
