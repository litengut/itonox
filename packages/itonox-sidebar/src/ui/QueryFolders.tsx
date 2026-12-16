/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import {
  Bookmark,
  ChevronRight,
  FileText,
  Folder,
  Plus,
  Search,
} from "lucide";
import { For, Show } from "solid-js";
import type { CustomQueryProps } from "@itonox/query/customQueries";
import type { ResultGroup } from "@itonox/query/pipeline";
import { customQuery } from "@itonox/query/savedQueries";
import { useApp } from "@itonox/core/context";
import { noteTitle, specOf, type Note } from "@itonox/core/notes";
import { noteTab, parseTabKey } from "@itonox/core/spaces";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import { emptyTree, queryOpenKey, type BranchLook, type QueryTree, type QueryTreeNode } from "../model";
import { useSidebar } from "../state";
import { tabMime } from "@itonox/ui/dragMime";

function shortcut(event: KeyboardEvent, actions?: readonly import("@itonox/query/treeDecorators").TreeAction[]) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
  const action = actions?.find((item) => item.shortcut === event.key.toLowerCase());
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();
  action.run();
}

/** A collapsible folder row: chevron, icon, label and its children when open. */
export function FolderRow(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: IconNode;
  label: string;
  title?: string;
  ariaLabel?: string;
  count?: number;
  /** data-sidebar-* attributes the context menu looks for. */
  attrs?: Record<string, string | undefined>;
  dropTarget?: boolean;
  onKeyDown?: (event: KeyboardEvent) => void;
  onDragOver?: (event: DragEvent) => void;
  onDragLeave?: (event: DragEvent) => void;
  onDrop?: (event: DragEvent) => void;
  /** A button shown on hover at the row's end, e.g. "New note in …". */
  action?: { label: string; onClick: () => void };
  children: JSX.Element;
}) {
  return (
    <div class="folder">
      <div class="folder-head">
        <button
          type="button"
          class="row folder-row"
          {...props.attrs}
          title={props.title ?? props.label}
          aria-label={props.ariaLabel}
          aria-expanded={props.open ? "true" : "false"}
          data-drop-target={props.dropTarget ? "" : undefined}
          onClick={() => props.onOpenChange(!props.open)}
          onKeyDown={(event) => props.onKeyDown?.(event)}
          onDragOver={(event) => props.onDragOver?.(event)}
          onDragLeave={(event) => props.onDragLeave?.(event)}
          onDrop={(event) => props.onDrop?.(event)}
        >
          <Icon
            icon={ChevronRight}
            size={13}
            class={props.open ? "folder-chevron open" : "folder-chevron"}
          />
          <Icon icon={props.icon} size={14} class="row-icon" />
          <span class="row-label">{props.label}</span>
          <Show when={props.count !== undefined}>
            <span class="row-meta">{props.count}</span>
          </Show>
        </button>
        <Show when={props.action}>
          {(action) => (
            <button
              type="button"
              class="folder-action"
              aria-label={action().label}
              title={action().label}
              onClick={() => action().onClick()}
            >
              <Icon icon={Plus} size={13} />
            </button>
          )}
        </Show>
      </div>
      <Show when={props.open}>
        <div class="folder-body" role="group" aria-label={props.label}>
          {props.children}
        </div>
      </Show>
    </div>
  );
}

/** A note listed under a query or tag branch. */
export function QueryResult(props: {
  item: Note;
  selected: boolean;
  expression?: string;
  matchId?: string;
}) {
  const state = useSidebar();
  const app = useApp();
  return (
    <button
      type="button"
      class="row result-row"
      data-sidebar-tree-query={props.expression}
      onKeyDown={(event) => shortcut(event, customQuery(props.expression ?? "")?.noteActions?.(props.item))}
      onDragEnd={() => state.endDrag()}
      data-sidebar-note={noteTab(props.item.id)}
      data-active={props.selected ? "" : undefined}
      aria-current={props.selected ? "page" : undefined}
      title={noteTitle(props.item)}
      draggable={props.item.id ? "true" : "false"}
      onDragStart={(event) => {
        if (!event.dataTransfer) return;
        state.setDraggedQuery(props.expression);
        state.setDraggedTab(noteTab(props.item.id));
        event.dataTransfer.setData(tabMime, props.item.id);
        event.dataTransfer.effectAllowed = "copyMove";
      }}
      onClick={() => app.open(props.item.id, props.matchId)}
      onDblClick={() => app.open(props.item.id, props.matchId, true)}
    >
      <Icon
        icon={specOf(props.item)?.icon ?? FileText}
        size={13}
        class="row-icon"
      />
      <span class="row-label">{noteTitle(props.item)}</span>
    </button>
  );
}

/** A query tree level: its branches first, then the notes no branch covers. */
export function QueryTreeLevel(props: {
  tree: QueryTree<Note>;
  /** The saved query this tree belongs to; keeps open state apart. */
  expression: string;
  look: (node: QueryTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  return (
    <>
      <For each={props.tree.children} keyed={(node) => node.key}>
        {(node) => (
          <QueryTreeBranch
            node={node()}
            expression={props.expression}
            look={props.look}
            activeId={props.activeId}
          />
        )}
      </For>
      <For each={props.tree.items} keyed={(item) => item.id}>
        {(item) => (
          <QueryResult expression={props.expression} item={item()} selected={noteTab(item().id) === props.activeId} />
        )}
      </For>
    </>
  );
}

function QueryTreeBranch(props: {
  node: QueryTreeNode<Note>;
  expression: string;
  look: (node: QueryTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  const state = useSidebar();
  const key = () => `${queryOpenKey(props.expression)}:${props.node.key}`;
  const look = () => props.look(props.node);
  const effect = (event: DragEvent) => {
    const ref = parseTabKey(state.draggedTab());
    const branch = look();
    if (!branch.drop || ref?.type !== "note") return;
    const mode = branch.dropEffect ? branch.dropEffect(ref.id) : "copy";
    return mode && (event.altKey || event.ctrlKey ? "copy" : mode);
  };
  return (
    <FolderRow
      open={state.treeOpen().has(key())}
      onOpenChange={(open) => state.toggleTree(key(), open)}
      icon={look().icon}
      label={look().label}
      onKeyDown={(event) => shortcut(event, look().actions)}
      action={customQuery(props.expression) && !look().create ? undefined : {
        label: `New note in ${look().label}`,
        onClick: () => state.newNoteIn(props.expression, props.node),
      }}
      attrs={{
        "data-sidebar-tree-branch": key(),
        "data-sidebar-tree-query": props.expression,
        "data-sidebar-tag": props.node.tag || undefined,
      }}
      dropTarget={state.dropTarget() === `tree:${key()}`}
      onDragOver={(event) => {
        const mode = effect(event);
        if (!mode) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = mode;
        state.setDropTarget(`tree:${key()}`);
      }}
      onDragLeave={state.leaveDropTarget}
      onDrop={(event) => {
        const drop = look().drop;
        const dragged = state.draggedTab();
        const ref = parseTabKey(dragged);
        const mode = effect(event);
        if (!mode || !drop || ref?.type !== "note") return;
        event.preventDefault();
        drop(ref.id, mode === "copy");
        state.endDrag();
      }}
    >
      <QueryTreeLevel
        tree={props.node}
        expression={props.expression}
        look={props.look}
        activeId={props.activeId}
      />
    </FolderRow>
  );
}

/** An opt-in renderer for extensions that supply a tree builder. */
export function TreeQueryFolder(props: CustomQueryProps) {
  const state = useSidebar();
  const expression = () => props.folder.expression;
  const view = () => state.savedView(expression());
  return (
    <FolderRow
      open={props.open}
      onOpenChange={props.onOpenChange}
      icon={Bookmark}
      label={props.folder.name}
      count={props.open ? view().results.length : undefined}
      attrs={{ "data-sidebar-query": expression() }}
    >
      <QueryTreeLevel
        tree={view().tree}
        expression={expression()}
        look={(node) => state.branchLook(expression(), node)}
        activeId={props.activeId}
      />
      <Show when={!view().tree.children.length && !view().tree.items.length}>
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}

function DraftResultGroup(props: {
  group: ResultGroup;
  expression: string;
  activeId: string | null;
}) {
  const state = useSidebar();
  const key = () => `draft:${props.expression}:${props.group.key}`;
  // Default draft groups to expanded unless explicitly collapsed.
  const open = () => !state.treeOpen().has(`closed:${key()}`);
  return (
    <FolderRow
      open={open()}
      onOpenChange={(next) => state.toggleTree(`closed:${key()}`, !next)}
      icon={Folder}
      label={props.group.label}
      count={props.group.count}
    >
      <For each={props.group.groups} keyed={(g) => g.key}>
        {(child) => (
          <DraftResultGroup
            group={child()}
            expression={props.expression}
            activeId={props.activeId}
          />
        )}
      </For>
      <For each={props.group.items} keyed={({ note }) => `${props.group.key}:${note.id}`}>
        {(entry) => (
          <QueryResult
            item={entry().note}
            matchId={entry().match?.id}
            selected={noteTab(entry().note.id) === props.activeId}
          />
        )}
      </For>
    </FolderRow>
  );
}

/** Ordinary searches are flat unless grouped by a property or `group:` directive. */
export function QueryFolder(props: {
  name: string;
  expression: string;
  saved?: boolean;
  activeId: string | null;
}) {
  const state = useSidebar();
  const open = () =>
    props.saved ? state.queryOpen(props.expression) : state.draftOpen();
  const shown = () => {
    if (!open()) return { results: [], tree: emptyTree };
    return props.saved
      ? state.savedView(props.expression)
      : { results: state.results(), tree: undefined };
  };
  const draftPipeline = () => (!props.saved && open() ? state.pipeline() : undefined);
  const count = () => {
    if (!open()) return undefined;
    if (props.saved) return shown().results.length;
    return draftPipeline()?.totalUnique;
  };
  const showSavedTree = () =>
    props.saved &&
    (!!state.groupedBy(props.expression) || (shown().tree?.children.length ?? 0) > 0);
  return (
    <FolderRow
      open={open()}
      onOpenChange={(value) =>
        props.saved
          ? state.expandQuery(props.expression, value)
          : state.setDraftOpen(value)
      }
      icon={props.saved ? Bookmark : Search}
      label={props.name}
      title={props.expression}
      count={count()}
      ariaLabel={props.saved ? undefined : `Query results for ${props.expression}`}
      attrs={{ "data-sidebar-query": props.saved ? props.expression : undefined }}
    >
      <Show
        when={showSavedTree()}
        fallback={
          <Show
            when={!props.saved && (draftPipeline()?.groups.length ?? 0) > 0}
            fallback={
              <Show
                when={!props.saved}
                fallback={
                  <For each={shown().results} keyed={({ item }) => item.id}>
                    {(entry) => (
                      <QueryResult
                        item={entry().item}
                        selected={noteTab(entry().item.id) === props.activeId}
                      />
                    )}
                  </For>
                }
              >
                <For
                  each={draftPipeline()?.results ?? []}
                  keyed={({ note }) => note.id}
                >
                  {(entry) => (
                    <QueryResult
                      item={entry().note}
                      matchId={entry().match?.id}
                      selected={noteTab(entry().note.id) === props.activeId}
                    />
                  )}
                </For>
              </Show>
            }
          >
            <For each={draftPipeline()?.groups ?? []} keyed={(g) => g.key}>
              {(group) => (
                <DraftResultGroup
                  group={group()}
                  expression={props.expression}
                  activeId={props.activeId}
                />
              )}
            </For>
          </Show>
        }
      >
        <QueryTreeLevel
          tree={shown().tree ?? emptyTree}
          expression={props.expression}
          look={(node) => state.branchLook(props.expression, node)}
          activeId={props.activeId}
        />
      </Show>
      <Show
        when={
          open() &&
          (props.saved
            ? !shown().results.length && !shown().tree?.children.length
            : !(draftPipeline()?.results.length ?? 0))
        }
      >
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}
