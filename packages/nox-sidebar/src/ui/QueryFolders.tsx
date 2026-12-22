/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import {
  Bookmark,
  ChevronRight,
  FileText,
  Folder,
  Plus,
} from "lucide";
import { createMemo, For, Show } from "solid-js";
import type { CustomQueryProps } from "@nox/query/customQueries";
import type { ResultGroup } from "@nox/query/pipeline";
import type { RankedNote } from "@nox/query/semantic";
import { entryReuse } from "@nox/properties/entryReuse";
import { customQuery } from "@nox/query/savedQueries";
import { noteTitle, specOf, type Note } from "@nox/core/notes";
import { noteTab, parseTabKey } from "@nox/core/spaces";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { emptyTree, manualOrder, queryOpenKey, type BranchLook, type QueryTree, type QueryTreeNode } from "../model";
import { useSidebar, type NoteDrop } from "../state";
import { tabMime } from "@nox/ui/dragMime";
import { useServices } from "@nox/core/extensions";

function shortcut(event: KeyboardEvent, actions?: readonly import("@nox/query/treeDecorators").TreeAction[]) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
  const action = actions?.find((item) => item.shortcut === event.key.toLowerCase());
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();
  action.run();
}

type SidebarState = ReturnType<typeof useSidebar>;

/** A drop target and the key that lights up while a note is dragged over it. */
type DropSpot = { key: string; drop: NoteDrop | undefined };

/** Drag handlers for a folder heading: a dragged note goes to `spot`'s drop. */
function noteDropHandlers(state: SidebarState, spot: () => DropSpot | undefined) {
  const landing = (event: DragEvent) => {
    const current = spot();
    const ref = parseTabKey(state.draggedTab());
    if (!current?.drop || ref?.type !== "note") return;
    const effect = current.drop.effect(ref.id);
    if (!effect) return;
    return { id: ref.id, spot: current, effect: event.altKey || event.ctrlKey ? ("copy" as const) : effect };
  };
  return {
    onDragOver(event: DragEvent) {
      const land = landing(event);
      if (!land) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = land.effect;
      state.setDropTarget(land.spot.key);
    },
    onDragLeave: state.leaveDropTarget,
    onDrop(event: DragEvent) {
      const land = landing(event);
      if (!land) return;
      event.preventDefault();
      land.spot.drop!.run(land.id, land.effect === "copy");
      state.endDrag();
    },
  };
}

/**
 * Drag handlers for a note row. A note from the same folder is moved before
 * or after the row (by the pointer's half). A note from elsewhere is filed
 * in the row's folder and, when that happens at once, put in place too.
 */
function rowDropHandlers(
  state: SidebarState,
  row: () => { id: string; spot?: DropSpot; siblings?: readonly string[] },
) {
  const landing = (event: DragEvent) => {
    const { id, spot, siblings } = row();
    const ref = parseTabKey(state.draggedTab());
    if (ref?.type !== "note" || ref.id === id) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const before = event.clientY < box.top + box.height / 2;
    if (siblings?.includes(ref.id))
      return { note: ref.id, target: id, before, siblings, effect: "move" as const };
    const drop = spot?.drop;
    const mode = drop?.effect(ref.id);
    if (!drop || !mode) return;
    return {
      note: ref.id,
      target: id,
      before,
      siblings: drop.arrange ? siblings : undefined,
      spot,
      effect: event.altKey || event.ctrlKey ? ("copy" as const) : mode,
    };
  };
  return {
    onDragOver(event: DragEvent) {
      const land = landing(event);
      if (!land) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = land.effect;
      // Filing elsewhere lights up the folder; a line shows the place.
      state.setDropTarget(land.spot?.key ?? null);
      state.setDropLine(land.siblings ? { noteId: land.target, before: land.before } : null);
    },
    onDragLeave: state.leaveDropTarget,
    onDrop(event: DragEvent) {
      const land = landing(event);
      if (!land) return;
      event.preventDefault();
      land.spot?.drop!.run(land.note, land.effect === "copy");
      if (land.siblings) state.arrange(land.siblings, land.note, land.target, land.before);
      state.endDrag();
    },
  };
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
  /** The folder this row is in: a note dropped on the row goes there. */
  dropSpot?: DropSpot;
  /** The folder's note ids as listed, when its notes can be rearranged. */
  siblings?: readonly string[];
}) {
  const state = useSidebar();
  const services = useServices();
  const drop = rowDropHandlers(state, () => ({
    id: props.item.id,
    spot: props.dropSpot,
    siblings: props.siblings,
  }));
  const line = () => {
    const current = state.dropLine();
    if (current?.noteId !== props.item.id) return undefined;
    return current.before ? "before" : "after";
  };
  return (
    <button
      type="button"
      class="row result-row"
      data-sidebar-tree-query={props.expression}
      onKeyDown={(event) => shortcut(event, customQuery(props.expression ?? "")?.noteActions?.(props.item))}
      onDragEnd={() => state.endDrag()}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      data-drop-line={line()}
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
      onClick={() => services.spaces.open({ type: "note", id: props.item.id }, { focus: props.matchId })}
      onDblClick={() => services.spaces.open({ type: "note", id: props.item.id }, { focus: props.matchId, keep: true })}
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
  /** Where notes dropped on this level's rows go. */
  dropSpot?: DropSpot;
}) {
  const items = () => manualOrder(props.tree.items, (item) => item);
  const ids = () => items().map((item) => item.id);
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
      <For each={items()} keyed={(item) => item.id}>
        {(item) => (
          <QueryResult
            expression={props.expression}
            item={item()}
            selected={noteTab(item().id) === props.activeId}
            dropSpot={props.dropSpot}
            siblings={ids()}
          />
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
  const spot = (): DropSpot => ({ key: `tree:${key()}`, drop: state.branchDrop(look()) });
  const drop = noteDropHandlers(state, spot);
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
      dropTarget={state.dropTarget() === spot().key}
      {...drop}
    >
      <QueryTreeLevel
        tree={props.node}
        expression={props.expression}
        look={props.look}
        activeId={props.activeId}
        dropSpot={spot()}
      />
    </FolderRow>
  );
}

/** An opt-in renderer for extensions that supply a tree builder. */
export function TreeQueryFolder(props: CustomQueryProps) {
  const state = useSidebar();
  const expression = () => props.folder.expression;
  const view = () => state.savedView(expression());
  const spot = (): DropSpot => ({ key: `query:${expression()}`, drop: state.queryDrop(expression()) });
  const drop = noteDropHandlers(state, spot);
  return (
    <FolderRow
      open={props.open}
      onOpenChange={props.onOpenChange}
      icon={Bookmark}
      label={props.folder.name}
      count={props.open ? view().results.length : undefined}
      attrs={{ "data-sidebar-query": expression() }}
      dropTarget={state.dropTarget() === spot().key}
      {...drop}
    >
      <QueryTreeLevel
        tree={view().tree}
        expression={expression()}
        look={(node) => state.branchLook(expression(), node)}
        activeId={props.activeId}
        dropSpot={spot()}
      />
      <Show when={!view().tree.children.length && !view().tree.items.length}>
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}

function ResultGroupRow(props: {
  group: ResultGroup;
  expression: string;
  saved?: boolean;
  activeId: string | null;
}) {
  const state = useSidebar();
  const key = () =>
    props.saved
      ? `${queryOpenKey(props.expression)}:${props.group.key}`
      : `draft:${props.expression}:${props.group.key}`;
  // Draft groups default to expanded; saved groups persist open state like folders.
  const open = () =>
    props.saved
      ? state.treeOpen().has(key())
      : !state.treeOpen().has(`closed:${key()}`);
  const spot = (): DropSpot => ({ key: `group:${key()}`, drop: state.groupDrop(props.group) });
  const drop = noteDropHandlers(state, spot);
  // Drafts (the palette's live search) keep their sort.
  const arranged = () => !!props.saved && state.arrangeable(props.expression);
  const reuse = entryReuse<RankedNote>();
  const items = createMemo(() => {
    const list = reuse(props.group.items);
    return arranged() ? manualOrder(list, ({ note }) => note) : list;
  });
  const ids = () => (arranged() ? items().map(({ note }) => note.id) : undefined);
  return (
    <FolderRow
      open={open()}
      onOpenChange={(next) =>
        props.saved
          ? state.toggleTree(key(), next)
          : state.toggleTree(`closed:${key()}`, !next)
      }
      icon={Folder}
      label={props.group.label}
      count={props.group.count}
      action={
        props.saved && !props.group.empty
          ? {
              label: `New note in ${props.group.label}`,
              onClick: () => state.newNoteInGroup(props.expression, props.group),
            }
          : undefined
      }
      dropTarget={state.dropTarget() === spot().key}
      {...drop}
    >
      <For each={props.group.groups} keyed={(g) => g.key}>
        {(child) => (
          <ResultGroupRow
            group={child()}
            expression={props.expression}
            saved={props.saved}
            activeId={props.activeId}
          />
        )}
      </For>
      <For each={items()} keyed={({ note }) => `${props.group.key}:${note.id}`}>
        {(entry) => (
          <QueryResult
            item={entry().note}
            matchId={entry().match?.ref}
            expression={props.saved ? props.expression : undefined}
            selected={noteTab(entry().note.id) === props.activeId}
            dropSpot={spot()}
            siblings={ids()}
          />
        )}
      </For>
    </FolderRow>
  );
}

/** Renders an ordinary saved query as a folder of its results. */
export function QueryFolder(props: {
  name: string;
  expression: string;
  activeId: string | null;
}) {
  const state = useSidebar();
  const open = () => state.queryOpen(props.expression);
  const result = () => (open() ? state.savedPipeline(props.expression) : undefined);
  const spot = (): DropSpot => ({ key: `query:${props.expression}`, drop: state.queryDrop(props.expression) });
  const drop = noteDropHandlers(state, spot);
  const arranged = () => state.arrangeable(props.expression);
  const reuse = entryReuse<RankedNote>();
  const results = createMemo(() => {
    const list = reuse(result()?.results ?? []);
    return arranged() ? manualOrder(list, ({ note }) => note) : list;
  });
  const ids = () => (arranged() ? results().map(({ note }) => note.id) : undefined);
  return (
    <FolderRow
      open={open()}
      onOpenChange={(value) => state.expandQuery(props.expression, value)}
      icon={Bookmark}
      label={props.name}
      title={props.expression}
      count={open() ? result()?.totalUnique : undefined}
      attrs={{ "data-sidebar-query": props.expression }}
      dropTarget={state.dropTarget() === spot().key}
      {...drop}
    >
      <Show
        when={(result()?.groups.length ?? 0) > 0}
        fallback={
          <For each={results()} keyed={({ note }) => note.id}>
            {(entry) => (
              <QueryResult
                item={entry().note}
                matchId={entry().match?.ref}
                expression={props.expression}
                selected={noteTab(entry().note.id) === props.activeId}
                dropSpot={spot()}
                siblings={ids()}
              />
            )}
          </For>
        }
      >
        <For each={result()?.groups ?? []} keyed={(g) => g.key}>
          {(group) => (
            <ResultGroupRow
              group={group()}
              expression={props.expression}
              saved
              activeId={props.activeId}
            />
          )}
        </For>
      </Show>
      <Show when={open() && !(result()?.results.length ?? 0)}>
        <p class="hint">No matching notes.</p>
      </Show>
    </FolderRow>
  );
}
