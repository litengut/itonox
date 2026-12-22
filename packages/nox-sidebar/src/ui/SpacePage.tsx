/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
import { LayoutGrid, Pin, Plus } from "lucide";
import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { points, useServices } from "@nox/core/extensions";
import { parseTabKey, spaceTabKeys, type Space } from "@nox/core/spaces";
import { customFolder } from "@nox/query/customQueries";
import { customQuery, foldersOf } from "@nox/query/savedQueries";
import { Icon } from "@nox/ui/Icon";
import { Panel } from "@nox/ui/Panel";
import { titleWithKey } from "@nox/core/commands";
import { spaceIconNode } from "../model";
import { QueryFolder } from "./QueryFolders";
import { useSidebar } from "../state";
import { TabRow } from "./TabRow";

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
        if (event.key === "Escape") {
          event.preventDefault();
          finish(false);
        }
      }}
    />
  );
}

/**
 * One space's sidebar: header, All notes, pinned notes, open tabs,
 * saved-query folders and synced sources. Pages of other spaces are shown read-only
 * while swiping (`current` is false: they are inert).
 */
export function SpacePage(props: { space: Space; current: boolean }) {
  const services = useServices();
  const state = useSidebar();
  let scroller!: HTMLDivElement;
  let tabsSection!: HTMLElement;
  let tabsHeight: number | null = null;

  const exists = (key: string) => {
    const ref = parseTabKey(key);
    if (!ref) return false;
    return ref.type === "page"
      ? points.pages.items().some((page) => page.id === ref.id)
      : services.notes.byId().has(ref.id);
  };
  const sameIds = (a: readonly string[] | undefined, b: readonly string[]) =>
    !!a && a.length === b.length && a.every((id, i) => id === b[i]);
  const tabIds = createMemo<string[]>((prev) => {
    const next = spaceTabKeys(props.space).filter(exists);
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

  const copyToLibrary = () => customQuery(state.draggedQuery() ?? "")?.copyToLibrary;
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
      <Panel class="page-card">
        <header
          class="page-header"
          data-sidebar-space={props.space.id}
          title={state.railShown() ? props.space.name : undefined}
          onDblClick={() => state.setRenamingSpace(props.space.id)}
        >
          <Icon icon={spaceIconNode(props.space.icon)} size={15} class="row-icon" />
          <Show
            when={state.renamingSpace() !== props.space.id}
            fallback={
              <SpaceNameInput
                name={props.space.name}
                onDone={(name) => {
                  state.setRenamingSpace(null);
                  if (name) services.spaces.edit(props.space.id, (space) => ({ ...space, name }));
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
            title={titleWithKey("All notes", services.commands.keyLabel("workbench.allNotes"))}
            aria-label="All notes"
            onClick={() => services.spaces.open(null)}
            data-drop-target={state.dropTarget() === "library" ? "" : undefined}
            onDragOver={(event) => {
              if (!copyToLibrary()) return;
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
              state.setDropTarget("library");
            }}
            onDragLeave={state.leaveDropTarget}
            onDrop={(event) => {
              const copy = copyToLibrary();
              const ref = parseTabKey(state.draggedTab());
              if (!copy || ref?.type !== "note") return;
              event.preventDefault();
              state.endDrag();
              copy(ref.id);
            }}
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
              services.spaces.togglePin(dragged);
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
              services.spaces.togglePin(dragged);
              state.endDrag();
            }}
          >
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
            <button
              type="button"
              class="row new-row"
              title={titleWithKey("New Excalidraw canvas", services.commands.keyLabel("notes.newCanvas"))}
              aria-label="New note"
              disabled={!services.library.ready()}
              onClick={() => services.notes.createAndOpen("canvas")}
            >
              <Icon icon={Plus} size={16} class="row-icon" />
              <span class="row-label">New note</span>
            </button>
          </section>

          <Show when={!state.railShown() && foldersOf(props.space).length > 0}>
            <div class="separator" role="separator" />
            <section class="tags-area" aria-label="Saved tag queries">
              <For each={foldersOf(props.space)} keyed={(query) => query.expression}>
                {(query) => (
                  <Show
                    when={customQuery(query().expression)}
                    fallback={
                      <QueryFolder
                        name={query().name}
                        expression={query().expression}
                        activeId={activeId()}
                      />
                    }
                  >
                    {(owner) => (
                      <Dynamic
                        component={owner().component}
                        folder={customFolder(owner().folder, query())}
                        activeId={activeId()}
                        notes={services.notes.all()}
                        catalog={services.properties}
                        open={state.queryOpen(query().expression)}
                        onOpenChange={(open: boolean) => state.expandQuery(query().expression, open)}
                      />
                    )}
                  </Show>
                )}
              </For>
            </section>
          </Show>
        </div>
      </Panel>
    </section>
  );
}
