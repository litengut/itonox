/** @jsxImportSource @solidjs/web */
import {
  Palette,
  FileText,
  Folder,
  Loader,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";
import { noteTab, parseTabKey, spaceTabKeys } from "@nox/core/spaces";
import { foldersOf } from "@nox/query/savedQueries";
import {
  customThemeFromLook,
  libraryThemeId,
  resolveSpaceTheme,
  spaceThemes,
} from "../themes";
import { spaceTint } from "../tint";
import { settingsSections } from "@nox/core/settingsSections";
import { rankSearchItems, searchTerms } from "@nox/query/fuzzySearch";
import { indexStatus, needsIndex } from "@nox/query/aiIndex";
import { noteTitle, specOf, type Note } from "@nox/core/notes";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { relativeTime } from "@nox/ui/time";
import { spaceIconNode } from "../model";
import { PropertySettings } from "@nox/properties/PropertySettings";
import {
  groupByRelativeDate,
  lastActivityAt,
  sortByProperty,
} from "@nox/query/sorting";
import { RailIcon } from "./RailIcon";
import { ShortcutsPanel } from "./ShortcutsPanel";
import { useServices } from "@nox/core/extensions";

export type LibrarySection =
  | "spaces"
  | "recent"
  | "tags"
  | "activity"
  | "shortcuts"
  | "settings";
type ActivityFilter = "all" | "chat" | "index" | "errors";

/** Most notes the Recent list shows. */
const RECENT_LIMIT = 80;

function formatDuration(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  return sec < 10 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`;
}

function formatTokens(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

/**
 * Zen-inspired leftmost Library drawer:
 * - Left icon rail (`Spaces`, `Recent`, `Tags`, `Activity`, `Shortcuts`, `Settings`)
 * - In `Spaces`, `Tags`, `Activity`, and `Shortcuts` (and narrower in `Recent`), expands over the
 *   window (with the content card peeking on the right edge, like Zen Browser)
 * - In `Settings`, stays docked with a Settings categories sidebar next to the
 *   rail while opening each selected section in the main big view.
 */
export function LibraryPage(props: {
  current: boolean;
  peeking: boolean;
  onSelectSpace: (id: string) => void;
  onCreateSpace: () => void;
  onReturnToSpace: () => void;
  onSwipeWheel: (event: WheelEvent) => void;
}) {
  const services = useServices();
  const [section, setSection] = createSignal<LibrarySection>("spaces");
  const [query, setQuery] = createSignal("");
  const [activityFilter, setActivityFilter] = createSignal<ActivityFilter>("all");
  const [draggedTab, setDraggedTab] = createSignal<{
    spaceId: string;
    noteId: string;
    pinned: boolean;
  } | null>(null);
  const [tabDrop, setTabDrop] = createSignal<{
    spaceId: string;
    noteId: string;
    after: boolean;
  } | null>(null);
  const [cardTabDrop, setCardTabDrop] = createSignal<string | null>(null);
  const [draggedSpaceId, setDraggedSpaceId] = createSignal<string | null>(null);
  const [spaceDrop, setSpaceDrop] = createSignal<{
    spaceId: string;
    after: boolean;
  } | null>(null);

  const clearDrag = () => {
    setDraggedTab(null);
    setTabDrop(null);
    setCardTabDrop(null);
    setDraggedSpaceId(null);
    setSpaceDrop(null);
  };
  const afterMidY = (event: DragEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  };
  const afterMidX = (event: DragEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return event.clientX > rect.left + rect.width / 2;
  };
  const visible = () => props.current || props.peeking;
  let drawerEl!: HTMLElement;

  // Keep .shell's target library size in sync so 1:1 finger swipes slide the
  // content card toward the exact width of the active section.
  createEffect(
    () => section(),
    (sec) => {
      const shell = drawerEl?.closest<HTMLElement>(".shell");
      if (!shell) return;
      shell.dataset.librarySize =
        sec === "spaces" ||
        sec === "activity" ||
        sec === "tags" ||
        sec === "shortcuts"
          ? "wide"
          : "compact";
    },
  );

  // Keep App's libraryMode in sync with whether this drawer is open and
  // whether it is in compact (Recent), wide (Spaces/Tags/Activity), or
  // docked Settings-sidebar mode.
  createEffect(
    () => ({ open: props.current, sec: section() }),
    ({ open, sec }) => {
      if (!open) {
        if (services.sidebar.libraryMode() === "settings" && services.ui.settingsOpen()) {
          services.ui.closeSettings();
        }
        services.sidebar.setLibraryMode("closed");
        return;
      }
      if (sec === "settings") {
        services.sidebar.setLibraryMode("settings");
        if (!services.ui.settingsOpen()) services.ui.openSettings(services.ui.settingsSection());
      } else {
        if (services.ui.settingsOpen()) services.ui.closeSettings();
        services.sidebar.setLibraryMode(
          sec === "spaces" ||
            sec === "activity" ||
            sec === "tags" ||
            sec === "shortcuts"
            ? "wide"
            : "compact",
        );
      }
    },
  );

  // Settings opened from anywhere (⌘, the palette, a menu) shows the
  // Settings list in this drawer; Sidebar slides the drawer open.
  createEffect(
    () => services.ui.settingsOpen(),
    (open) => {
      if (open && section() !== "settings") {
        setSection("settings");
        setQuery("");
      }
    },
  );

  const terms = createMemo(() => searchTerms(query()));

  const recentGroups = createMemo(() => {
    if (!visible() || section() !== "recent") return [];
    services.notes.today(); // Regroup at local midnight even if the drawer stays open.
    const opened = services.notes.lastOpened();
    const activity = (note: Note) => lastActivityAt(note, opened);
    const sorted = sortByProperty(services.notes.all(), activity);
    const list = terms().length
      ? rankSearchItems(sorted, terms(), noteTitle)
      : sorted;
    return groupByRelativeDate(list.slice(0, RECENT_LIMIT), activity);
  });

  const activityStats = createMemo(() => {
    if (!visible() || section() !== "activity") {
      return { indexed: 0, total: 0, pending: 0, chats: 0, tokens: 0, actions: 0 };
    }
    const notes = services.notes.all();
    const log = services.aiIndex.indexLog();
    let indexed = 0;
    let pending = 0;
    for (const note of notes) {
      if (indexStatus(note) === "indexed") indexed++;
      if (needsIndex(note)) pending++;
    }
    let chats = 0;
    let tokens = 0;
    let actions = 0;
    for (const entry of log) {
      if (entry.kind === "chat") chats++;
      tokens += entry.tokens ?? 0;
      actions += entry.actions ?? 0;
    }
    return { indexed, total: notes.length, pending, chats, tokens, actions };
  });

  const filteredActivity = createMemo(() => {
    if (!visible() || section() !== "activity") return [];
    const f = activityFilter();
    return services.aiIndex.indexLog().filter((entry) => {
      if (f === "all") return true;
      if (f === "errors") return !!entry.error || !!entry.stopped;
      if (f === "chat") return entry.kind === "chat";
      return entry.kind !== "chat";
    });
  });

  // Zoom the clicked space card into the sidebar's slot so leaving the
  // Library reads as "entering" that space. A detached clone does the flight
  // because the drawer itself clips its content and fades out underneath it.
  const flyCardToSidebar = (card: HTMLElement) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // The drawer is portalled outside .shell, so look the sidebar up globally.
    const sidebar = document.querySelector<HTMLElement>(".shell .sidebar");
    const from = card.getBoundingClientRect();
    const toW = sidebar?.offsetWidth ?? 0;
    const toH = sidebar?.offsetHeight ?? window.innerHeight;
    if (!toW || !from.width) return;

    const ghost = card.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-dragging");
    ghost.removeAttribute("data-tab-drop");
    ghost.removeAttribute("data-space-drop");
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      position: "fixed",
      zIndex: "40",
      margin: "0",
      left: "0",
      top: "0",
      width: `${from.width}px`,
      height: `${from.height}px`,
      pointerEvents: "none",
      transformOrigin: "0 0",
      transition: "none",
      overflow: "hidden",
    });
    document.body.appendChild(ghost);
    card.style.visibility = "hidden";

    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
    const flight = ghost.animate(
      [
        {
          transform: `translate(${from.left}px, ${from.top}px)`,
          width: `${from.width}px`,
          height: `${from.height}px`,
          borderRadius: "16px",
          opacity: 1,
        },
        {
          transform: "translate(0px, 0px)",
          width: `${toW}px`,
          height: `${toH}px`,
          borderRadius: "0px",
          opacity: 1,
          offset: 0.7,
        },
        {
          transform: "translate(0px, 0px)",
          width: `${toW}px`,
          height: `${toH}px`,
          borderRadius: "0px",
          opacity: 0,
        },
      ],
      { duration: 420, easing, fill: "forwards" },
    );
    const cleanup = () => {
      ghost.remove();
      card.style.visibility = "";
    };
    flight.onfinish = cleanup;
    flight.oncancel = cleanup;
  };

  const openNoteAndReturn = (spaceId: string | null, noteId: string) => {
    if (spaceId && spaceId !== services.spaces.active().id) {
      services.spaces.switchTo(spaceId);
    }
    services.spaces.open({ type: "note", id: noteId });
    props.onReturnToSpace();
  };

  function onDrawerWheel(event: WheelEvent) {
    // Let the Spaces board scroll sideways first when it overflows.
    const board = (event.target as Element | null)?.closest<HTMLElement>(
      ".zen-spaces-board",
    );
    if (
      board &&
      board.scrollWidth > board.clientWidth + 2 &&
      board.scrollLeft < board.scrollWidth - board.clientWidth - 2
    ) {
      return;
    }
    props.onSwipeWheel(event);
  }

  // Render the Library drawer as a fixed GPU-composited layer outside the
  // scroll-snap viewport so opening/closing animates pure `transform` + `opacity`
  // with zero `width` layout thrash or ResizeObserver churn.
  return (
    <section
      ref={drawerEl}
      class="library-drawer"
      data-open={props.current ? "" : undefined}
      data-library-section={section()}
      aria-label="Library"
      aria-hidden={props.current ? undefined : "true"}
      inert={!props.current}
      onWheel={onDrawerWheel}
    >
      <div class="library-layout">
        <nav class="library-rail" aria-label="Library sections">
          <div class="library-rail-top">
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "spaces" ? "" : undefined}
              onClick={() => {
                setSection("spaces");
                setQuery("");
              }}
            >
              <RailIcon name="spaces" />
              <span>Spaces</span>
            </button>
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "recent" ? "" : undefined}
              onClick={() => {
                setSection("recent");
                setQuery("");
              }}
            >
              <RailIcon name="recent" />
              <span>Recent</span>
            </button>
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "tags" ? "" : undefined}
              onClick={() => {
                setSection("tags");
                setQuery("");
              }}
            >
              <RailIcon name="tags" />
              <span>Properties</span>
            </button>
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "activity" ? "" : undefined}
              onClick={() => {
                setSection("activity");
                setQuery("");
              }}
            >
              <Show
                when={services.aiIndex.indexing() || services.chat.runningChat()}
                fallback={<RailIcon name="activity" />}
              >
                <Icon icon={Loader} size={22} class="rail-icon spin" />
              </Show>
              <span>Activity</span>
            </button>
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "shortcuts" ? "" : undefined}
              onClick={() => {
                setSection("shortcuts");
                setQuery("");
              }}
            >
              <RailIcon name="shortcuts" />
              <span>Shortcuts</span>
            </button>
            <button
              type="button"
              class="library-rail-item"
              data-active={section() === "settings" ? "" : undefined}
              onClick={() => {
                setSection("settings");
                services.ui.openSettings(services.ui.settingsSection());
              }}
            >
              <RailIcon name="settings" />
              <span>Settings</span>
            </button>
          </div>

          <div class="library-rail-bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Edit Library theme"
              title="Edit Library theme"
              onClick={() =>
                services.sidebar.editingThemeSpaceId()
                  ? services.sidebar.closeThemeEditor()
                  : services.sidebar.openThemeEditor(libraryThemeId)
              }
            >
              <Icon icon={Palette} size={15} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="New space"
              title="New space"
              onClick={() => {
                if (services.ui.settingsOpen()) services.ui.closeSettings();
                props.onCreateSpace();
              }}
            >
              <Icon icon={Plus} size={15} />
            </Button>
          </div>
        </nav>

        <div class="library-body">
          <Switch>
            {/* ------------------------------ SPACES (Zen frosted cards) */}
            <Match when={section() === "spaces"}>
              <div class="zen-spaces-board scroll-on-move">
                <For each={services.spaces.state().spaces} keyed={(space) => space.id}>
                  {(space) => {
                    const theme = () => ({
                      label: customThemeFromLook(space().look)
                        ? "Custom"
                        : spaceThemes[resolveSpaceTheme(space().look.theme)].label,
                      ...spaceTint(space()),
                    });
                    const noteFromKey = (key: string): Note[] => {
                      const ref = parseTabKey(key);
                      const note =
                        ref?.type === "note" ? services.notes.byId().get(ref.id) : undefined;
                      return note ? [note] : [];
                    };
                    const pinnedNotes = () => space().pinned.flatMap(noteFromKey);
                    const openNotes = () => spaceTabKeys(space()).flatMap(noteFromKey);
                    const isCurrentSpace = () =>
                      space().id === services.spaces.active().id;
                    const renderTabRow = (
                      note: () => Note,
                      pinned: boolean,
                    ) => {
                      const isDragging = () =>
                        draggedTab()?.spaceId === space().id &&
                        draggedTab()?.noteId === note().id;
                      const dropSide = () => {
                        const d = tabDrop();
                        if (
                          !d ||
                          d.spaceId !== space().id ||
                          d.noteId !== note().id
                        )
                          return undefined;
                        return d.after ? "after" : "before";
                      };
                      const canDropHere = () => {
                        const drag = draggedTab();
                        if (!drag) return false;
                        if (drag.spaceId === space().id) {
                          return drag.pinned === pinned && drag.noteId !== note().id;
                        }
                        return !pinned;
                      };
                      return (
                        <button
                          type="button"
                          class="zen-space-card-row"
                          draggable="true"
                          data-active={
                            space().active === noteTab(note().id) ? "" : undefined
                          }
                          data-dragging={isDragging() ? "" : undefined}
                          data-drop={dropSide()}
                          onDragStart={(event) => {
                            event.stopPropagation();
                            setDraggedSpaceId(null);
                            setSpaceDrop(null);
                            setDraggedTab({
                              spaceId: space().id,
                              noteId: note().id,
                              pinned,
                            });
                            if (event.dataTransfer) {
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", note().id);
                            }
                          }}
                          onDragOver={(event) => {
                            if (!canDropHere()) return;
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.dataTransfer)
                              event.dataTransfer.dropEffect = "move";
                            setCardTabDrop(null);
                            setTabDrop({
                              spaceId: space().id,
                              noteId: note().id,
                              after: afterMidY(event),
                            });
                          }}
                          onDragLeave={() => {
                            const d = tabDrop();
                            if (
                              d?.spaceId === space().id &&
                              d?.noteId === note().id
                            ) {
                              setTabDrop(null);
                            }
                          }}
                          onDrop={(event) => {
                            const drag = draggedTab();
                            if (!drag || !canDropHere()) return;
                            event.preventDefault();
                            event.stopPropagation();
                            const after = afterMidY(event);
                            if (drag.spaceId === space().id) {
                              services.spaces.move(
                                noteTab(drag.noteId),
                                noteTab(note().id),
                                after,
                                space().id,
                              );
                            } else {
                              services.spaces.moveBetweenSpaces(
                                noteTab(drag.noteId),
                                drag.spaceId,
                                space().id,
                                noteTab(note().id),
                                after,
                              );
                            }
                            clearDrag();
                          }}
                          onDragEnd={clearDrag}
                          onClick={(event) => {
                            event.stopPropagation();
                            const card =
                              event.currentTarget.closest<HTMLElement>(
                                ".zen-space-card",
                              );
                            if (card) flyCardToSidebar(card);
                            openNoteAndReturn(space().id, note().id);
                          }}
                        >
                          <Icon
                            icon={specOf(note())?.icon ?? FileText}
                            size={14}
                          />
                          <span>{noteTitle(note()) || "Untitled"}</span>
                        </button>
                      );
                    };
                    return (
                      <article
                        class="zen-space-card"
                        draggable={services.spaces.state().spaces.length > 1 ? "true" : "false"}
                        data-active={isCurrentSpace() ? "" : undefined}
                        data-dragging={
                          draggedSpaceId() === space().id ? "" : undefined
                        }
                        data-tab-drop={
                          cardTabDrop() === space().id ? "" : undefined
                        }
                        data-space-drop={
                          spaceDrop()?.spaceId === space().id
                            ? spaceDrop()!.after
                              ? "after"
                              : "before"
                            : undefined
                        }
                        style={`--card-h:${theme().h};--card-c:${theme().c}`}
                        onDragStart={(event) => {
                          if (draggedTab()) return;
                          setDraggedSpaceId(space().id);
                          if (event.dataTransfer) {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", space().id);
                          }
                        }}
                        onDragOver={(event) => {
                          const tab = draggedTab();
                          if (tab && tab.spaceId !== space().id) {
                            event.preventDefault();
                            if (event.dataTransfer)
                              event.dataTransfer.dropEffect = "move";
                            setCardTabDrop(space().id);
                            return;
                          }
                          const movingSpace = draggedSpaceId();
                          if (movingSpace && movingSpace !== space().id) {
                            event.preventDefault();
                            if (event.dataTransfer)
                              event.dataTransfer.dropEffect = "move";
                            setSpaceDrop({
                              spaceId: space().id,
                              after: afterMidX(event),
                            });
                          }
                        }}
                        onDragLeave={(event) => {
                          if (
                            event.currentTarget.contains(
                              event.relatedTarget as Node | null,
                            )
                          )
                            return;
                          if (cardTabDrop() === space().id) setCardTabDrop(null);
                          if (spaceDrop()?.spaceId === space().id)
                            setSpaceDrop(null);
                        }}
                        onDrop={(event) => {
                          const tab = draggedTab();
                          if (tab && tab.spaceId !== space().id) {
                            event.preventDefault();
                            services.spaces.moveBetweenSpaces(
                              noteTab(tab.noteId),
                              tab.spaceId,
                              space().id,
                            );
                            clearDrag();
                            return;
                          }
                          const movingSpace = draggedSpaceId();
                          if (movingSpace && movingSpace !== space().id) {
                            event.preventDefault();
                            services.spaces.moveSpace(
                              movingSpace,
                              space().id,
                              afterMidX(event),
                            );
                            clearDrag();
                          }
                        }}
                        onDragEnd={clearDrag}
                        onClick={(event) => {
                          flyCardToSidebar(event.currentTarget);
                          props.onSelectSpace(space().id);
                        }}
                      >
                        <header class="zen-space-card-head">
                          <div class="zen-space-card-title">
                            <Icon
                              icon={spaceIconNode(space().icon)}
                              size={15}
                            />
                            <h3>{space().name}</h3>
                          </div>
                          <span class="zen-space-card-theme">
                            {theme().label}
                          </span>
                        </header>

                        <div class="zen-space-card-list scroll-on-move">
                          <For
                            each={foldersOf(space())}
                            keyed={(q) => q.expression}
                          >
                            {(q) => (
                              <div class="zen-space-card-folder">
                                <Icon icon={Folder} size={14} />
                                <span>{q().name}</span>
                              </div>
                            )}
                          </For>

                          <For each={pinnedNotes()} keyed={(n) => n.id}>
                            {(note) => renderTabRow(note, true)}
                          </For>

                          <Show
                            when={
                              (pinnedNotes().length > 0 ||
                                foldersOf(space()).length > 0) &&
                              openNotes().length > 0
                            }
                          >
                            <div class="zen-space-card-sep" />
                          </Show>

                          <For each={openNotes()} keyed={(n) => n.id}>
                            {(note) => renderTabRow(note, false)}
                          </For>

                          <Show
                            when={
                              !pinnedNotes().length &&
                              !openNotes().length &&
                              !foldersOf(space()).length
                            }
                          >
                            <p class="zen-space-card-empty">
                              No open tabs in this space yet.
                            </p>
                          </Show>
                        </div>

                        <footer class="zen-space-card-foot">
                          <span class="zen-space-card-count">
                            {openNotes().length + pinnedNotes().length}{" "}
                            {openNotes().length + pinnedNotes().length === 1
                              ? "tab"
                              : "tabs"}
                          </span>
                          <Show when={services.spaces.state().spaces.length > 1}>
                            <button
                              type="button"
                              class="zen-space-card-action"
                              aria-label={`Delete ${space().name}`}
                              title="Delete space"
                              onClick={(event) => {
                                event.stopPropagation();
                                services.spaces.remove(space().id);
                              }}
                            >
                              <Icon icon={Trash2} size={13} />
                            </button>
                          </Show>
                        </footer>
                      </article>
                    );
                  }}
                </For>

                <button
                  type="button"
                  class="zen-space-add-btn"
                  aria-label="Create a new space"
                  title="Create a new space"
                  onClick={() => props.onCreateSpace()}
                >
                  <Icon icon={Plus} size={18} />
                </button>
              </div>
            </Match>

            {/* ------------------------------ SETTINGS (sidebar next to rail) */}
            <Match when={section() === "settings"}>
              <div class="library-settings-nav">
                <header class="library-panel-head">
                  <h2>Settings</h2>
                  <p>Pick a section to change it.</p>
                </header>
                <div class="library-settings-list scroll-on-move">
                  <For each={settingsSections()}>
                    {(entry) => {
                      const active = () =>
                        services.ui.settingsOpen() && services.ui.settingsSection() === entry.id;
                      const icon = () =>
                        entry.id === "appearance" && services.ui.appearance() === "dark"
                          ? Moon
                          : entry.icon;
                      return (
                        <button
                          type="button"
                          class="library-settings-item"
                          data-active={active() ? "" : undefined}
                          onClick={() => services.ui.openSettings(entry.id)}
                        >
                          <span class="library-settings-icon">
                            <Icon icon={icon()} size={15} />
                          </span>
                          <span class="library-settings-text">
                            <span class="library-settings-label">
                              {entry.label}
                            </span>
                            <span class="library-settings-hint">
                              {entry.hint}
                            </span>
                          </span>
                        </button>
                      );
                    }}
                  </For>
                </div>
              </div>
            </Match>

            {/* ------------------------------ ACTIVITY (Zen AI Pulse hub) */}
            <Match when={section() === "activity"}>
              <div class="zen-activity-hub scroll-on-move">
                <header class="zen-activity-hero">
                  <div class="zen-activity-hero-title">
                    <span
                      class="zen-activity-orb"
                      data-busy={
                        services.aiIndex.indexing() || services.chat.runningChat() ? "" : undefined
                      }
                    >
                      <Icon
                        icon={
                          services.aiIndex.indexing() || services.chat.runningChat()
                            ? Loader
                            : Sparkles
                        }
                        size={18}
                        class={
                          services.aiIndex.indexing() || services.chat.runningChat()
                            ? "spin"
                            : undefined
                        }
                      />
                    </span>
                    <div>
                      <h2>AI Activity</h2>
                      <p>
                        {services.aiIndex.indexProgress() ??
                          (services.chat.runningChat()
                            ? "Claude is working…"
                            : activityStats().pending > 0
                              ? `${activityStats().pending} notes ready to index`
                              : "All notes indexed and up to date")}
                      </p>
                    </div>
                  </div>
                  <div class="zen-activity-controls">
                    <button
                      type="button"
                      class="zen-pill-toggle"
                      data-on={services.aiIndex.autoIndex() ? "" : undefined}
                      onClick={() => services.aiIndex.setAutoIndex(!services.aiIndex.autoIndex())}
                    >
                      Auto-index
                    </button>
                    <button
                      type="button"
                      class="zen-pill-toggle"
                      data-on={services.aiIndex.autoTag() ? "" : undefined}
                      onClick={() => services.aiIndex.setAutoTag(!services.aiIndex.autoTag())}
                    >
                      Auto-tag
                    </button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={services.aiIndex.indexing() || !services.library.ready()}
                      onClick={() => void services.aiIndex.buildIndex()}
                    >
                      <Icon icon={Sparkles} size={13} />
                      Index now
                    </Button>
                  </div>
                </header>

                <div class="zen-activity-stats">
                  <div class="zen-stat-card">
                    <span class="zen-stat-value">
                      {activityStats().indexed}/{activityStats().total}
                    </span>
                    <span class="zen-stat-label">Indexed notes</span>
                  </div>
                  <div class="zen-stat-card">
                    <span class="zen-stat-value">{activityStats().chats}</span>
                    <span class="zen-stat-label">Claude chats</span>
                  </div>
                  <div class="zen-stat-card">
                    <span class="zen-stat-value">
                      {formatTokens(activityStats().tokens)}
                    </span>
                    <span class="zen-stat-label">Tokens used</span>
                  </div>
                  <div class="zen-stat-card">
                    <span class="zen-stat-value">
                      {activityStats().actions}
                    </span>
                    <span class="zen-stat-label">Tool actions</span>
                  </div>
                </div>

                <div class="zen-activity-bar">
                  <div class="zen-activity-filters" role="tablist">
                    {(
                      [
                        ["all", "All"],
                        ["chat", "Chats"],
                        ["index", "Indexing"],
                        ["errors", "Errors"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        type="button"
                        role="tab"
                        class="zen-filter-pill"
                        aria-selected={activityFilter() === id ? "true" : "false"}
                        data-active={activityFilter() === id ? "" : undefined}
                        onClick={() => setActivityFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Show when={services.aiIndex.indexLog().length > 0}>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => services.aiIndex.clearIndexLog()}
                    >
                      Clear log
                    </Button>
                  </Show>
                </div>

                <div class="zen-activity-timeline">
                  <For each={filteredActivity()} keyed={(entry) => entry.id}>
                    {(entry) => (
                      <article
                        class="zen-activity-card"
                        data-error={entry().error ? "" : undefined}
                      >
                        <div class="zen-activity-card-head">
                          <span class="zen-activity-kind">
                            <Icon
                              icon={
                                entry().kind === "chat"
                                  ? MessageSquare
                                  : Sparkles
                              }
                              size={13}
                            />
                            {entry().kind === "chat"
                              ? "Claude chat"
                              : entry().auto
                                ? "Auto-index"
                                : "Manual index"}
                          </span>
                          <span class="zen-activity-meta">
                            {entry().model} · {formatDuration(entry().durationMs)}
                            {entry().tokens
                              ? ` · ${formatTokens(entry().tokens!)} tok`
                              : ""}
                            {" · "}
                            {relativeTime(entry().at, Date.now())}
                          </span>
                        </div>

                        <Show when={entry().prompt}>
                          <p class="zen-activity-prompt">{entry().prompt}</p>
                        </Show>
                        <Show when={entry().error}>
                          <p class="zen-activity-error">{entry().error}</p>
                        </Show>

                        <Show when={entry().notes.length > 0}>
                          <div class="zen-activity-notes">
                            <For
                              each={entry().notes}
                              keyed={(n) => n.id}
                            >
                              {(item) => (
                                <button
                                  type="button"
                                  class="zen-activity-note-chip"
                                  onClick={() =>
                                    openNoteAndReturn(null, item().id)
                                  }
                                >
                                  <span>{item().title || "Untitled"}</span>
                                  <Show when={item().added.length > 0}>
                                    <span class="zen-activity-added">
                                      +{item().added.join(", ")}
                                    </span>
                                  </Show>
                                </button>
                              )}
                            </For>
                          </div>
                        </Show>
                      </article>
                    )}
                  </For>
                  <Show when={!filteredActivity().length}>
                    <div class="zen-activity-empty">
                      <Icon icon={Sparkles} size={20} />
                      <p>No AI activity recorded yet.</p>
                    </div>
                  </Show>
                </div>
              </div>
            </Match>

            {/* ------------------------------ RECENT */}
            <Match when={section() === "recent"}>
              <div class="zen-library-panel">
                <div class="library-search">
                  <Icon icon={Search} size={14} class="search-icon" />
                  <input
                    type="search"
                    class="search-input"
                    placeholder="Search recent notes…"
                    aria-label="Search recent notes"
                    value={query()}
                    onInput={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        // Handled here: don't let the global Escape close
                        // the Library when it only cleared the filter.
                        event.preventDefault();
                        if (query()) setQuery("");
                        else props.onReturnToSpace();
                      }
                    }}
                  />
                </div>
                <div class="library-list scroll-on-move">
                  <For each={recentGroups()} keyed={(g) => g.label}>
                    {(group) => (
                      <div class="zen-recent-group">
                        <h4 class="zen-group-label">{group().label}</h4>
                        <For each={group().items} keyed={(note) => note.id}>
                          {(note) => (
                            <button
                              type="button"
                              class="row result-row"
                              data-active={
                                services.spaces.activeKey() === noteTab(note().id) ? "" : undefined
                              }
                              onClick={() => openNoteAndReturn(null, note().id)}
                            >
                              <Icon
                                icon={specOf(note())?.icon ?? FileText}
                                size={14}
                                class="row-icon"
                              />
                              <span class="row-label">
                                {noteTitle(note()) || "Untitled"}
                              </span>
                            </button>
                          )}
                        </For>
                      </div>
                    )}
                  </For>
                  <Show when={!recentGroups().length}>
                    <p class="hint">No matching notes.</p>
                  </Show>
                </div>
              </div>
            </Match>

            {/* ------------------------------ SHORTCUTS */}
            <Match when={section() === "shortcuts"}>
              <ShortcutsPanel
                query={query()}
                onQueryChange={setQuery}
                onReturnToSpace={props.onReturnToSpace}
              />
            </Match>

            {/* ------------------------------ PROPERTIES (tags inside) */}
            <Match when={section() === "tags"}>
              <div class="zen-library-panel">
                <div class="library-search">
                  <Icon icon={Search} size={14} class="search-icon" />
                  <input
                    type="search"
                    class="search-input"
                    placeholder="Filter properties and tags…"
                    aria-label="Filter properties and tags"
                    value={query()}
                    onInput={(event) => setQuery(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        // Handled here: don't let the global Escape close
                        // the Library when it only cleared the filter.
                        event.preventDefault();
                        if (query()) setQuery("");
                        else props.onReturnToSpace();
                      }
                    }}
                  />
                </div>
                <div class="min-h-0 flex-1 overflow-y-auto pb-3 scroll-on-move">
                  <PropertySettings
                    embedded
                    query={query()}
                    onShowNotes={(filter) => {
                      services.overview.setFilter(filter);
                      services.spaces.open(null);
                      props.onReturnToSpace();
                    }}
                  />
                </div>
              </div>
            </Match>
          </Switch>
        </div>
      </div>
    </section>
  );
}
