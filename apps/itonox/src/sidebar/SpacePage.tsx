/** @jsxImportSource @solidjs/web */
import { LayoutGrid, Pin, Plus } from "lucide";
import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { useApp } from "../app/context";
import { spaceTabIds, type Space } from "../app/spaces";
import { activityTabId } from "../notes";
import { Icon } from "../ui/Icon";
import { shortcutLabel } from "../ui/Kbd";
import { spaceIconNodes } from "./model";
import { QueryFolder } from "./QueryFolders";
import { useSidebar } from "./state";
import { TabRow } from "./TabRow";
import { TagFolders } from "./TagFolders";

/** Inline space name editor: Enter or blur saves, Escape cancels. */
function SpaceNameInput(props: {
  name: string;
  onDone: (name: string | null) => void;
}) {
  let element!: HTMLInputElement;
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const value = element.value.trim();
    props.onDone(save && value && value !== props.name ? value : null);
  };
  onSettled(() => {
    element.focus();
    element.select();
  });
  return (
    <input
      ref={element}
      class="space-name-input"
      aria-label="Space name"
      value={props.name}
      spellcheck={false}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(true);
        if (event.key === "Escape") finish(false);
      }}
    />
  );
}

/**
 * One space's sidebar: header, All notes, pinned notes, saved-query folders,
 * OneNote notebooks and open tabs. Pages of other spaces are shown read-only
 * while swiping (`current` is false: they are inert).
 */
export function SpacePage(props: { space: Space; current: boolean }) {
  const app = useApp();
  const state = useSidebar();
  let scroller!: HTMLDivElement;
  let tabsSection!: HTMLElement;
  let tabsHeight: number | null = null;

  const exists = (id: string) =>
    id === activityTabId || app.notesById().has(id);
  const sameIds = (a: readonly string[] | undefined, b: readonly string[]) =>
    !!a && a.length === b.length && a.every((id, i) => id === b[i]);
  const tabIds = createMemo<string[]>((prev) => {
    const next = spaceTabIds(props.space).filter(exists);
    return sameIds(prev, next) ? prev! : next;
  });
  const pinnedIds = createMemo<string[]>((prev) => {
    const next = props.space.pinned.filter(exists);
    return sameIds(prev, next) ? prev! : next;
  });
  const activeId = () => props.space.active;

  // Keep the scroll position stable when the open-tabs list grows or shrinks.
  createEffect(
    () => [tabIds().length, props.space.preview],
    () => {
      const height = tabsSection.offsetHeight;
      if (tabsHeight !== null && height)
        scroller.scrollTop += height - tabsHeight;
      tabsHeight = height || null;
    },
  );

  const canDropPin = () => {
    const dragged = state.draggedTab();
    return !!dragged && !pinnedIds().includes(dragged) && exists(dragged);
  };
  const canDropUnpin = () => {
    const dragged = state.draggedTab();
    return !!dragged && pinnedIds().includes(dragged);
  };

  return (
    <section
      class="page"
      aria-label={`${props.space.name} space`}
      aria-hidden={props.current ? undefined : "true"}
      inert={!props.current}
      data-current={props.current ? "" : undefined}
    >
      <header
        class="page-header"
        data-sidebar-space={props.space.id}
        title={state.railShown() ? props.space.name : undefined}
        onDblClick={() => state.setRenamingSpace(props.space.id)}
      >
        <Icon icon={spaceIconNodes[props.space.icon]} size={15} class="row-icon" />
        <Show
          when={state.renamingSpace() !== props.space.id}
          fallback={
            <SpaceNameInput
              name={props.space.name}
              onDone={(name) => {
                state.setRenamingSpace(null);
                if (name) app.editSpace(props.space.id, { name });
              }}
            />
          }
        >
          <h2 class="page-title" title="Double-click to rename">
            {props.space.name}
          </h2>
        </Show>
      </header>

      <div class="page-scroll scroll-on-move" ref={scroller}>
        <button
          type="button"
          class="row all-notes-row"
          data-active={activeId() === null ? "" : undefined}
          aria-current={activeId() === null ? "page" : undefined}
          aria-keyshortcuts="Meta+O Control+O"
          title={`All notes (${shortcutLabel("O")})`}
          aria-label="All notes"
          onClick={() => app.open(null)}
        >
          <Icon icon={LayoutGrid} size={14} class="row-icon" />
          <span class="row-label">All notes</span>
        </button>

        <section
          class="pinned-area"
          aria-label="Pinned notes"
          data-drop-target={
            state.dropTarget() === "pin" && canDropPin() ? "" : undefined
          }
          onDragOver={(event) => {
            if (!canDropPin()) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            state.setDropTarget("pin");
          }}
          onDragLeave={(event) => state.leaveDropTarget(event)}
          onDrop={(event) => {
            const dragged = state.draggedTab();
            if (!dragged || !canDropPin()) return;
            event.preventDefault();
            app.togglePin(dragged);
            state.endDrag();
          }}
        >
          <For each={pinnedIds()}>
            {(id, index) => (
              <TabRow
                id={id}
                siblings={pinnedIds()}
                index={index()}
                pinned
                selected={activeId() === id}
              />
            )}
          </For>
          <Show when={!pinnedIds().length && canDropPin()}>
            <div class="drop-hint">
              <Icon icon={Pin} size={13} />
              Drop to pin
            </div>
          </Show>
          <Show when={!state.railShown()}>
            <For each={props.space.queries} keyed={(query) => query.expression}>
              {(query) => (
                <QueryFolder
                  name={query().name}
                  expression={query().expression}
                  tree={query().tree}
                  saved
                  activeId={activeId()}
                />
              )}
            </For>
          </Show>
        </section>

        <div class="separator" role="separator" />

        <section
          ref={tabsSection}
          class="tabs-area"
          aria-label="Open notes"
          onDragOver={(event) => {
            if (!canDropUnpin()) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            const dragged = state.draggedTab();
            if (!dragged || !canDropUnpin()) return;
            event.preventDefault();
            app.togglePin(dragged);
            state.endDrag();
          }}
        >
          <button
            type="button"
            class="row new-row"
            title={`New Excalidraw canvas (${shortcutLabel("T")})`}
            aria-label="New note"
            disabled={!app.ready()}
            onClick={() => app.create("canvas")}
          >
            <Icon icon={Plus} size={14} class="row-icon" />
            <span class="row-label">New note</span>
          </button>
          <nav class="tabs" aria-label="Open notes">
            <For each={tabIds()}>
              {(id, index) => (
                <TabRow
                  id={id}
                  siblings={tabIds()}
                  index={index()}
                  preview={props.space.preview === id}
                  selected={activeId() === id}
                />
              )}
            </For>
          </nav>
        </section>

        {/* Tabs on top: the tabs above stay mounted but are hidden (CSS), and
            the sidebar browses by tag instead. */}
        <Show when={app.tabLayout() === "horizontal" && !state.railShown()}>
          <TagFolders activeId={activeId()} />
        </Show>
      </div>
    </section>
  );
}
