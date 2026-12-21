/** @jsxImportSource @solidjs/web */
import { ChevronRight, GripVertical, Plus, X } from "lucide";
import { createSignal, For, Show } from "solid-js";
import type { PropertyRenderProps, Scalar } from "@itonox/core/properties";
import { Icon } from "@itonox/ui/Icon";
import { asList, moveItem, removeItem, replaceItem, type ScalarKind } from "../scalars";
import { ScalarField } from "./ScalarField";
import { cn } from "@itonox/ui/cn";
import { propertyAddButton, propertyHover, propertyIconButton } from "../styles";

/** A list of scalars; in the panel, rows that can be edited, removed and reordered. */
export function ListRenderer(props: PropertyRenderProps) {
  const kind = () => {
    const { type } = props.property;
    return type.id === "list" || type.id === "set" ? type.item : "text";
  };
  const items = () => asList(props.value);
  const editable = () => props.place === "panel" && !!props.onChange;
  return (
    <Show
      when={editable()}
      fallback={<span class="property-text">{items().join(", ")}</span>}
    >
      <ListEditor {...props} kind={kind()} />
    </Show>
  );
}

function ListEditor(props: PropertyRenderProps & { kind: ScalarKind }) {
  const items = () => asList(props.value);
  const [adding, setAdding] = createSignal(
    props.kind !== "checkbox" && !!props.autofocus && !items().length,
  );
  const [collapsed, setCollapsed] = createSignal(items().length > 5);
  const [dragFrom, setDragFrom] = createSignal<number | null>(null);
  const [dropAt, setDropAt] = createSignal<number | null>(null);
  let list: HTMLOListElement | undefined;

  const write = (next: Scalar[]) => props.onChange?.(next.length ? next : undefined);
  const move = (from: number, to: number, focus = true) => {
    if (to < 0 || to >= items().length || from === to) return;
    write(moveItem(items(), from, to));
    props.announce?.(`Moved to position ${to + 1} of ${items().length}`);
    if (focus)
      queueMicrotask(() =>
        list?.querySelector<HTMLElement>(`[data-handle="${to}"]`)?.focus(),
      );
  };
  const add = () => {
    if (props.kind === "checkbox") write([...items(), false]);
    else setAdding(true);
  };
  const name = () => props.property.name;

  return (
    <div class="flex min-w-0 flex-1 flex-col">
      <Show when={items().length > 1}>
        <button
          type="button"
          class={cn(propertyAddButton, propertyHover)}
          aria-expanded={collapsed() ? "false" : "true"}
          onClick={() => setCollapsed(!collapsed())}
        >
          <Icon icon={ChevronRight} size={11} class={collapsed() ? "" : "rotate-90"} />
          {items().length} items
        </button>
      </Show>
      <Show when={!collapsed() || items().length <= 1}>
        <ol class="flex flex-col" ref={list}>
          <For each={items()} keyed={false}>
            {(item, index) => (
              <li
                class="flex items-start gap-0.5 rounded-sm data-dragging:opacity-45 data-drop:shadow-[inset_0_2px_0_var(--accent)]"
                data-dragging={dragFrom() === index ? "" : undefined}
                data-drop={dropAt() === index && dragFrom() !== index ? "" : undefined}
                onDragOver={(event: DragEvent) => {
                  if (dragFrom() === null) return;
                  event.preventDefault();
                  setDropAt(index);
                }}
                onDrop={(event: DragEvent) => {
                  event.preventDefault();
                  const from = dragFrom();
                  setDragFrom(null);
                  setDropAt(null);
                  if (from !== null) move(from, index, false);
                }}
              >
                <button
                  type="button"
                  class={cn(propertyIconButton, propertyHover, "cursor-grab text-fg-faint")}
                  draggable="true"
                  data-handle={index}
                  aria-label={`Item ${index + 1} of ${
                    items().length
                  }. Press Up or Down to move`}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  onDragStart={(event: DragEvent) => {
                    setDragFrom(index);
                    event.dataTransfer?.setData("text/plain", String(item()));
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDropAt(null);
                  }}
                  onKeyDown={(event: KeyboardEvent) => {
                    const delta =
                      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                    if (!delta) return;
                    event.preventDefault();
                    event.stopPropagation();
                    move(index, index + delta);
                  }}
                >
                  <Icon icon={GripVertical} size={12} />
                </button>
                <ScalarField
                  kind={props.kind}
                  value={item()}
                  label={`${name()} item ${index + 1}`}
                  onCommit={(value) =>
                    write(
                      value === undefined
                        ? removeItem(items(), index)
                        : replaceItem(items(), index, value),
                    )
                  }
                />
                <button
                  type="button"
                  class={cn(propertyIconButton, "enabled:hover:bg-field-hover enabled:hover:text-surface-fg")}
                  aria-label={`Remove item ${index + 1} from ${name()}`}
                  onClick={() => write(removeItem(items(), index))}
                >
                  <Icon icon={X} size={11} />
                </button>
              </li>
            )}
          </For>
        </ol>
        <Show
          when={adding()}
          fallback={
            <button type="button" class={cn(propertyAddButton, propertyHover)} onClick={add}>
              <Icon icon={Plus} size={11} /> Add item
            </button>
          }
        >
          <ScalarField
            kind={props.kind}
            value={undefined}
            label={`New ${name()} item`}
            placeholder="New item"
            autofocus
            onCommit={(value) => {
              if (value !== undefined) write([...items(), value]);
            }}
            onCancel={() => setAdding(false)}
          />
        </Show>
      </Show>
    </div>
  );
}
