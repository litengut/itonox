/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import {
  Blocks,
  Bookmark,
  ChevronRight,
  FileText,
  PenLine,
  Plus,
  Search,
} from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "../app/context";
import type { Note } from "../notes";
import type { TagTree, TagTreeNode } from "../tagTree";
import { Icon, type IconNode } from "../ui/Icon";
import { emptyTree, queryOpenKey, type BranchLook } from "./model";
import { useSidebar } from "./state";
import { tabMime } from "./TabRow";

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
export function QueryResult(props: { item: Note; selected: boolean }) {
  const app = useApp();
  return (
    <button
      type="button"
      class="row result-row"
      data-sidebar-note={props.item.id}
      data-active={props.selected ? "" : undefined}
      aria-current={props.selected ? "page" : undefined}
      title={props.item.title}
      draggable={props.item.id ? "true" : "false"}
      onDragStart={(event) => {
        if (!event.dataTransfer) return;
        event.dataTransfer.setData(tabMime, props.item.id);
        event.dataTransfer.effectAllowed = "copyMove";
      }}
      onClick={() => app.open(props.item.id)}
      onDblClick={() => app.open(props.item.id, undefined, true)}
    >
      <Icon
        icon={
          props.item.kind === "canvas"
            ? PenLine
            : props.item.kind === "interactive"
              ? Blocks
              : FileText
        }
        size={13}
        class="row-icon"
      />
      <span class="row-label">{props.item.title}</span>
    </button>
  );
}

/** A tag tree level: its branches first, then the notes no branch covers. */
export function TagTreeLevel(props: {
  tree: TagTree<Note>;
  /** The saved query this tree belongs to; keeps open state apart. */
  expression: string;
  look: (node: TagTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  return (
    <>
      <For each={props.tree.children} keyed={(node) => node.key}>
        {(node) => (
          <TagTreeBranch
            node={node()}
            expression={props.expression}
            look={props.look}
            activeId={props.activeId}
          />
        )}
      </For>
      <For each={props.tree.items} keyed={(item) => item.id}>
        {(item) => (
          <QueryResult item={item()} selected={item().id === props.activeId} />
        )}
      </For>
    </>
  );
}

function TagTreeBranch(props: {
  node: TagTreeNode<Note>;
  expression: string;
  look: (node: TagTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  const app = useApp();
  const state = useSidebar();
  const key = () => `${queryOpenKey(props.expression)}:${props.node.key}`;
  const look = () => props.look(props.node);
  const canDrop = () => !!look().section && !!state.draggedTab();
  return (
    <FolderRow
      open={state.treeOpen().has(key())}
      onOpenChange={(open) => state.toggleTree(key(), open)}
      icon={look().icon}
      label={look().label}
      action={{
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
        if (!canDrop()) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        state.setDropTarget(`tree:${key()}`);
      }}
      onDragLeave={state.leaveDropTarget}
      onDrop={(event) => {
        const section = look().section;
        const dragged = state.draggedTab();
        if (!section || !dragged) return;
        event.preventDefault();
        void app.uploadToOneNote(dragged, section);
        state.endDrag();
      }}
    >
      <TagTreeLevel
        tree={props.node}
        expression={props.expression}
        look={props.look}
        activeId={props.activeId}
      />
    </FolderRow>
  );
}

/**
 * A search result folder: the draft query's temporary one, or a saved query.
 * Saved queries run only while open; `tree` arranges them by their own tags,
 * with branches named after their source where one is known (OneNote). A
 * query grouped by a property shows a branch per value instead.
 */
export function QueryFolder(props: {
  name: string;
  expression: string;
  saved?: boolean;
  tree?: boolean;
  activeId: string | null;
}) {
  const state = useSidebar();
  const open = () =>
    props.saved ? state.queryOpen(props.expression) : state.draftOpen();
  const shown = () => {
    if (!open()) return { results: [], tree: emptyTree };
    return props.saved
      ? state.savedView(props.expression, props.tree)
      : { results: state.results(), tree: undefined };
  };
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
      count={props.saved && open() ? shown().results.length : undefined}
      ariaLabel={props.saved ? undefined : `Query results for ${props.expression}`}
      attrs={{ "data-sidebar-query": props.saved ? props.expression : undefined }}
    >
      <Show
        when={props.saved && (props.tree || state.groupedBy(props.expression))}
        fallback={
          <For each={shown().results} keyed={({ item }) => item.id}>
            {(entry) => (
              <QueryResult
                item={entry().item}
                selected={entry().item.id === props.activeId}
              />
            )}
          </For>
        }
      >
        <TagTreeLevel
          tree={shown().tree ?? emptyTree}
          expression={props.expression}
          look={(node) => state.branchLook(props.expression, node)}
          activeId={props.activeId}
        />
      </Show>
      <Show when={open() && !shown().results.length}>
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}
