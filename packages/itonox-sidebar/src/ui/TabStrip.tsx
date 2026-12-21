/** @jsxImportSource @solidjs/web */
import { LayoutGrid, Plus, X } from "lucide";
import { createEffect, For, onCleanup, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import type { Tab } from "@itonox/core/spaces";
import { tabMime } from "@itonox/ui/dragMime";
import { TitleInput } from "./TabRow";
import { useSidebar } from "../state";
import { Icon } from "@itonox/ui/Icon";
import { keyComboToLabel, titleWithKey } from "@itonox/core/commands";
import "./tabStrip.css";

/**
 * Browser-style tabs above the content, shown when the tab layout is
 * horizontal. Same tabs as the sidebar's open notes: drag to reorder, drag to
 * the sidebar to pin, tag or add to Essentials; drop a pinned note here to
 * unpin it.
 */
export function TabStrip() {
  const app = useApp();
  const state = useSidebar();
  let scroller!: HTMLDivElement;

  const ids = () => app.tabs().map((tab) => tab.key);
  const isTab = (id: string | null) => !!id && ids().includes(id);
  const isPinned = (id: string | null) =>
    !!id && app.pinnedTabs().some((tab) => tab.key === id);

  // Keep the active tab in view, like a browser. Scrolls only the strip
  // (scrollIntoView would also scroll its ancestors).
  createEffect(
    () => app.active(),
    (active) => {
      if (!active) return;
      const frame = requestAnimationFrame(() => {
        const tab = scroller?.querySelector<HTMLElement>(
          `[data-strip-tab="${CSS.escape(active)}"]`,
        );
        if (!tab) return;
        const left = tab.offsetLeft - scroller.offsetLeft;
        const right = left + tab.offsetWidth;
        if (left < scroller.scrollLeft) scroller.scrollLeft = left;
        else if (right > scroller.scrollLeft + scroller.clientWidth)
          scroller.scrollLeft = right - scroller.clientWidth;
      });
      return () => cancelAnimationFrame(frame);
    },
  );

  // A two-finger sideways swipe over the strip switches spaces, like the
  // sidebar. One space per gesture: the gesture ends once wheel events
  // (including momentum) stop for a moment.
  let swipe = 0;
  let swiped = false;
  let swipeTimer = 0;
  function onWheel(event: WheelEvent) {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      // A vertical mouse wheel scrolls the tabs sideways.
      scroller.scrollLeft += event.deltaY;
      return;
    }
    event.preventDefault();
    window.clearTimeout(swipeTimer);
    swipeTimer = window.setTimeout(() => {
      swipe = 0;
      swiped = false;
    }, 160);
    if (swiped || app.syncing()) return;
    swipe += event.deltaX;
    if (Math.abs(swipe) < 48) return;
    swiped = true;
    app.switchSpaceBy(swipe > 0 ? 1 : -1);
  }
  onCleanup(() => window.clearTimeout(swipeTimer));

  return (
    <div
      class="flex h-9 min-w-0 flex-none animate-[strip-in_200ms_var(--ease-out)] items-center gap-1 rounded-md data-drop-target:bg-accent-soft data-drop-target:shadow-[inset_0_0_0_1.5px_var(--accent)]"
      onWheel={onWheel}
      data-drop-target={
        state.dropTarget() === "strip" && isPinned(state.draggedTab())
          ? ""
          : undefined
      }
      onDragOver={(event) => {
        if (!isPinned(state.draggedTab())) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        state.setDropTarget("strip");
      }}
      onDragLeave={(event) => state.leaveDropTarget(event)}
      onDrop={(event) => {
        const dragged = state.draggedTab();
        if (!dragged || !isPinned(dragged)) return;
        event.preventDefault();
        app.togglePin(dragged);
        state.endDrag();
      }}
    >
      <button
        type="button"
        class="grid flex-none place-items-center text-fg-muted transition-colors duration-120 hover:bg-hover hover:text-fg h-8 w-[30px] rounded-[10px] data-active:bg-active data-active:text-fg data-active:shadow-active"
        data-active={app.active() === null ? "" : undefined}
        aria-current={app.active() === null ? "page" : undefined}
        aria-label="All notes"
        title={titleWithKey("All notes", app.commands.keyLabel("workbench.allNotes"))}
        onClick={() => app.open(null)}
      >
        <Icon icon={LayoutGrid} size={14} />
      </button>
      <div
        class="scrollbar-none flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto overflow-y-hidden"
        ref={scroller}
        role="tablist"
        aria-label="Open notes"
      >
        <For each={app.tabs()} keyed={(tab) => tab.key}>
          {(tab, index) => (
            <StripTab
              tab={tab()}
              index={index()}
              siblings={ids()}
              isTab={isTab}
            />
          )}
        </For>
        <button
          type="button"
          class="grid flex-none place-items-center text-fg-muted transition-colors duration-120 hover:bg-hover hover:text-fg h-8 w-[30px] rounded-[10px] disabled:opacity-50"
          aria-label="New note"
          title={titleWithKey("New Excalidraw canvas", app.commands.keyLabel("notes.newCanvas"))}
          disabled={!app.ready()}
          onClick={() => app.create("canvas")}
        >
          <Icon icon={Plus} size={15} />
        </button>
      </div>
    </div>
  );
}

function StripTab(props: {
  tab: Tab;
  index: number;
  siblings: readonly string[];
  isTab: (id: string | null) => boolean;
}) {
  const app = useApp();
  const state = useSidebar();
  const id = () => props.tab.key;
  const selected = () => app.active() === id();
  const preview = () => app.previewTabId() === id();
  const renaming = () => state.renamingId() === `strip:${id()}`;
  const shortcut = () =>
    props.index < 8
      ? props.index + 1
      : props.index === props.siblings.length - 1
      ? 9
      : null;

  const afterMidpoint = (event: DragEvent) => {
    const { left, width } = (
      event.currentTarget as HTMLElement
    ).getBoundingClientRect();
    return event.clientX >= left + width / 2;
  };
  const canReorder = (dragged: string | null) =>
    !!dragged &&
    dragged !== id() &&
    props.isTab(dragged) &&
    !preview() &&
    dragged !== app.previewTabId();

  return (
    <div
      class="strip-tab group relative flex h-8 min-w-24 flex-[0_1_200px] items-center rounded-[10px] text-fg transition-[background-color,box-shadow] duration-120 select-none hover:bg-hover data-active:bg-active data-active:shadow-active data-dragging:opacity-45"
      role="presentation"
      data-strip-tab={id()}
      data-sidebar-note={id()}
      data-active={selected() ? "" : undefined}
      data-preview={preview() ? "" : undefined}
      data-dragging={state.draggedTab() === id() ? "" : undefined}
      data-insert={
        state.dropTarget() === `strip-before:${id()}`
          ? "before"
          : state.dropTarget() === `strip-after:${id()}`
          ? "after"
          : undefined
      }
      draggable={renaming() ? "false" : "true"}
      onDragStart={(event) => {
        if (props.tab.ref.type === "note")
          event.dataTransfer?.setData(tabMime, props.tab.ref.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "copyMove";
        state.setDraggedTab(id());
      }}
      onDragEnd={() => state.endDrag()}
      onDragOver={(event) => {
        if (!canReorder(state.draggedTab())) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        state.setDropTarget(
          `${afterMidpoint(event) ? "strip-after" : "strip-before"}:${id()}`,
        );
      }}
      onDragLeave={(event) => state.leaveDropTarget(event)}
      onDrop={(event) => {
        const dragged = state.draggedTab();
        if (!canReorder(dragged)) return;
        event.preventDefault();
        event.stopPropagation();
        app.moveTab(dragged!, id(), afterMidpoint(event));
        state.endDrag();
      }}
    >
      <Show
        when={!renaming()}
        fallback={
          <TitleInput
            title={props.tab.title}
            onDone={(next) => {
              state.setRenamingId(null);
              if (next !== null && props.tab.ref.type === "note")
                app.renameNote(props.tab.ref.id, next);
            }}
          />
        }
      >
        <button
          type="button"
          class="strip-tab-main flex h-full min-w-0 flex-1 cursor-default items-center gap-[7px] rounded-[10px] pr-1 pl-2.5 text-left text-[12.5px] font-medium"
          role="tab"
          aria-selected={selected() ? "true" : "false"}
          aria-label={props.tab.title}
          aria-keyshortcuts={
            preview() ? undefined : "Alt+ArrowLeft Alt+ArrowRight"
          }
          title={`${props.tab.title}${
            shortcut() ? ` (${keyComboToLabel(`Mod+${shortcut()}`)})` : ""
          }${preview() ? " · Preview" : ""}`}
          onClick={() => app.open(id())}
          onAuxClick={(event) => {
            if (event.button !== 1) return;
            event.preventDefault();
            app.closeTab(id());
          }}
          onDblClick={() => {
            app.keepTab(id());
            if (props.tab.ref.type === "note")
              state.setRenamingId(`strip:${id()}`);
          }}
          onKeyDown={(event) => {
            if (
              !event.altKey ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
            )
              return;
            const after = event.key === "ArrowRight";
            const neighbor = props.siblings[props.index + (after ? 1 : -1)];
            if (!neighbor || preview() || neighbor === app.previewTabId())
              return;
            event.preventDefault();
            app.moveTab(id(), neighbor, after);
            const current = id();
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>(
                  `[data-strip-tab="${CSS.escape(current)}"] .strip-tab-main`,
                )
                ?.focus(),
            );
          }}
        >
          <Icon icon={props.tab.icon} size={13} class="flex-none text-fg-muted group-data-active:text-fg" />
          <span class="min-w-0 flex-1 truncate group-data-preview:italic">{props.tab.title}</span>
        </button>
        <button
          type="button"
          class="grid flex-none place-items-center text-fg-muted transition-colors duration-120 hover:bg-hover hover:text-fg mr-[5px] size-5 rounded-[6px] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-active:opacity-100"
          aria-label={`Close ${props.tab.title}`}
          title={`Close ${props.tab.title}`}
          onClick={() => app.closeTab(id())}
        >
          <Icon icon={X} size={12} />
        </button>
      </Show>
    </div>
  );
}
