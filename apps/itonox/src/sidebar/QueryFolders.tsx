/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import {
  BookOpen as BookIcon,
  Bookmark,
  ChevronRight,
  FileText,
  PenLine,
  Search,
} from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "../app/context";
import type { Note } from "../notes";
import type { TagTree, TagTreeNode } from "../tagTree";
import { Icon, type IconNode } from "../ui/Icon";
import { emptyTree, oneNoteRootKey, queryTree, type BranchLook } from "./model";
import { useSidebar } from "./state";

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
  children: JSX.Element;
}) {
  return (
    <div class="folder">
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
      onClick={() => app.open(props.item.id)}
      onDblClick={() => app.open(props.item.id, undefined, true)}
    >
      <Icon
        icon={props.item.kind === "canvas" ? PenLine : FileText}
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
  /** Prefix that keeps open state apart between trees. */
  treeId: string;
  look: (node: TagTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  return (
    <>
      <For each={props.tree.children} keyed={(node) => node.key}>
        {(node) => (
          <TagTreeBranch
            node={node()}
            treeId={props.treeId}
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
  treeId: string;
  look: (node: TagTreeNode<Note>) => BranchLook;
  activeId: string | null;
}) {
  const app = useApp();
  const state = useSidebar();
  const key = () => `${props.treeId}:${props.node.key}`;
  const look = () => props.look(props.node);
  const canDrop = () => !!look().section && !!state.draggedTab();
  return (
    <FolderRow
      open={state.treeOpen().has(key())}
      onOpenChange={(open) => state.toggleTree(key(), open)}
      icon={look().icon}
      label={look().label}
      attrs={{
        "data-sidebar-tree-branch": key(),
        "data-sidebar-tag": props.node.tag,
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
        treeId={props.treeId}
        look={props.look}
        activeId={props.activeId}
      />
    </FolderRow>
  );
}

/**
 * A search result folder: the draft query's temporary one, or a saved query.
 * Saved queries run only while open; `tree` arranges them by their own tags.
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
    props.saved
      ? state.expandedQueries().has(props.expression)
      : state.draftOpen();
  const shown = () => {
    if (!open()) return { results: [], tree: emptyTree };
    return props.saved
      ? queryTree(state.indexed(), props.expression, state.folders())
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
      ariaLabel={props.saved ? undefined : `Query results for ${props.expression}`}
      attrs={{ "data-sidebar-query": props.saved ? props.expression : undefined }}
    >
      <Show
        when={props.tree && props.saved}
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
          treeId={`query:${props.expression}`}
          look={state.tagLook}
          activeId={props.activeId}
        />
      </Show>
      <Show when={open() && !shown().results.length}>
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}

/** The synced OneNote notebooks as a tree of folders. */
export function OneNoteTree(props: { activeId: string | null }) {
  const state = useSidebar();
  return (
    <Show when={state.oneNote().results.length > 0}>
      <section aria-label="OneNote notebooks" data-sidebar-onenote-tree>
        <FolderRow
          open={state.treeOpen().has(oneNoteRootKey)}
          onOpenChange={(open) => state.toggleTree(oneNoteRootKey, open)}
          icon={BookIcon}
          label="OneNote"
          title="Synced OneNote notebooks"
          count={state.oneNote().results.length}
        >
          <TagTreeLevel
            tree={state.oneNote().tree}
            treeId={oneNoteRootKey}
            look={state.oneNoteBranchLook}
            activeId={props.activeId}
          />
        </FolderRow>
      </section>
    </Show>
  );
}
