/** @jsxImportSource @solidjs/web */
import { Asterisk, FileText, Sparkles, X } from "lucide";
import { createSignal, onSettled, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { activityTabId, claudeTabId, isPageTab } from "@itonox/agent/chat";
import { noteTitle, specOf, type Note } from "@itonox/core/notes";
import { Icon } from "@itonox/ui/Icon";
import { keyComboToLabel } from "@itonox/core/commands";
import { Kbd } from "@itonox/ui/Kbd";
import { useSidebar } from "../state";

import { tabMime } from "@itonox/ui/dragMime";

export function noteIcon(note: Note) {
  return note.id === activityTabId
    ? Sparkles
    : note.id === claudeTabId
      ? Asterisk
      : (specOf(note)?.icon ?? FileText);
}

/** Inline title editor: Enter or blur saves, Escape cancels. */
export function TitleInput(props: {
  title: string;
  onDone: (title: string | null) => void;
}) {
  const [value, setValue] = createSignal(props.title);
  let done = false;
  let element!: HTMLTextAreaElement;

  // Grow to fit the whole title instead of scrolling it sideways.
  const grow = () => {
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  };
  const finish = (next: string | null) => {
    if (done) return;
    done = true;
    const trimmed = next?.trim();
    props.onDone(trimmed && trimmed !== props.title ? trimmed : null);
  };

  onSettled(() => {
    element.focus();
    element.select();
    grow();
  });

  return (
    <textarea
      ref={element}
      class="title-input"
      aria-label="Note title"
      rows={1}
      value={value()}
      onInput={(event) => {
        const next = event.currentTarget.value.replace(/\n/g, "");
        if (next !== event.currentTarget.value) event.currentTarget.value = next;
        setValue(next);
        grow();
      }}
      onBlur={() => finish(value())}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(value());
        }
        if (event.key === "Escape") finish(null);
      }}
    />
  );
}

/**
 * An open or pinned note in a space page. Drag to reorder, drag into the
 * pinned area to pin, onto a tag or synced section to tag or upload.
 */
export function TabRow(props: {
  id: string;
  /** Ids in the list this row belongs to, for reordering. */
  siblings: readonly string[];
  index: number;
  pinned?: boolean;
  preview?: boolean;
  selected: boolean;
}) {
  const app = useApp();
  const state = useSidebar();
  const note = () => app.tabNote(props.id);
  const title = () => {
    const current = note();
    return current ? noteTitle(current) : "";
  };
  const shortcut = () =>
    props.pinned
      ? null
      : props.index < 8
        ? props.index + 1
        : props.index === props.siblings.length - 1
          ? 9
          : null;
  const renaming = () => state.renamingId() === props.id;
  const draggable = () => !renaming();
  const sameList = (dragged: string | null) =>
    !!dragged && dragged !== props.id && props.siblings.includes(dragged);

  const afterMidpoint = (event: DragEvent) => {
    const { top, height } = (
      event.currentTarget as HTMLElement
    ).getBoundingClientRect();
    return event.clientY >= top + height / 2;
  };
  const reorderBlocked = (dragged: string | null) =>
    props.preview || dragged === app.previewTabId();

  return (
    <Show when={note()}>
      {(current) => (
        <div
          class="row tab"
          data-sidebar-note={props.id}
          data-active={props.selected ? "" : undefined}
          data-preview={props.preview ? "" : undefined}
          data-pinned={props.pinned ? "" : undefined}
          data-dragging={state.draggedTab() === props.id ? "" : undefined}
          data-insert={
            state.dropTarget() === `before:${props.id}`
              ? "before"
              : state.dropTarget() === `after:${props.id}`
                ? "after"
                : undefined
          }
          draggable={draggable() ? "true" : "false"}
          onDragStart={(event) => {
            event.dataTransfer?.setData(tabMime, props.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "copyMove";
            state.setDraggedTab(props.id);
          }}
          onDragEnd={() => state.endDrag()}
          onDragOver={(event) => {
            const dragged = state.draggedTab();
            if (!sameList(dragged) || reorderBlocked(dragged)) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            state.setDropTarget(
              `${afterMidpoint(event) ? "after" : "before"}:${props.id}`,
            );
          }}
          onDragLeave={(event) => state.leaveDropTarget(event)}
          onDrop={(event) => {
            const dragged = state.draggedTab();
            if (!dragged || !sameList(dragged) || reorderBlocked(dragged)) return;
            event.preventDefault();
            event.stopPropagation();
            app.moveTab(dragged, props.id, afterMidpoint(event));
            state.endDrag();
          }}
        >
          <Show
            when={!renaming()}
            fallback={
              <TitleInput
                title={noteTitle(current())}
                onDone={(next) => {
                  state.setRenamingId(null);
                  if (next !== null) app.renameNote(props.id, next);
                }}
              />
            }
          >
            <button
              type="button"
              class="tab-main"
              aria-label={title()}
              aria-current={props.selected ? "page" : undefined}
              aria-keyshortcuts={
                props.preview ? undefined : "Alt+ArrowUp Alt+ArrowDown"
              }
              title={`${title()}${
                shortcut() ? ` (${keyComboToLabel(`Mod+${shortcut()}`)})` : ""
              }${props.preview ? " · Preview" : ""}`}
              onClick={() => app.open(props.id)}
              onAuxClick={(event) => {
                // Middle-click closes an open tab (the rail has no close button).
                if (event.button === 1 && !props.pinned) {
                  event.preventDefault();
                  app.closeTab(props.id);
                }
              }}
              onDblClick={() => {
                if (isPageTab(props.id)) {
                  app.keepTab(props.id);
                  return;
                }
                app.keepTab(props.id);
                state.setRenamingId(props.id);
              }}
              onKeyDown={(event) => {
                if (
                  !event.altKey ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                )
                  return;
                const after = event.key === "ArrowDown";
                const neighbor = props.siblings[props.index + (after ? 1 : -1)];
                if (neighbor && !props.preview && neighbor !== app.previewTabId()) {
                  event.preventDefault();
                  app.moveTab(props.id, neighbor, after);
                  // The row is re-created in its new place; keep keyboard focus.
                  const id = props.id;
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(
                        `[data-sidebar-note="${CSS.escape(id)}"].tab .tab-main`,
                      )
                      ?.focus(),
                  );
                }
              }}
            >
              <Icon icon={noteIcon(current())} size={14} class="row-icon" />
              <span class="row-label">{title()}</span>
            </button>
            <Show when={shortcut()}>
              <Kbd class="tab-kbd">
                {keyComboToLabel(`Mod+${shortcut()}`)}
              </Kbd>
            </Show>
            <Show when={!props.pinned}>
              <button
                type="button"
                class="tab-close"
                aria-label={`Close ${title()}`}
                title={`Close ${title()}`}
                onClick={() => app.closeTab(props.id)}
              >
                <Icon icon={X} size={13} />
              </button>
            </Show>
          </Show>
        </div>
      )}
    </Show>
  );
}
