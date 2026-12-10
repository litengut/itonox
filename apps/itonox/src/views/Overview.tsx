/** @jsxImportSource @solidjs/web */
import { TagText } from "../tags/TagText";
import { Input } from "@ui-sdk/solid/input";
import { MenuItem, MenuSeparator } from "@ui-sdk/solid/menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import {
  Eye,
  FileText,
  Filter,
  FilterX,
  History,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide";
import { createMemo, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { isCardBodyClick } from "../cardClick";
import {
  noteCreationDate,
  noteDescription,
  noteSummary,
  preview,
  type Note,
} from "../notes";
import {
  defaultTagColor,
  tagColorClass,
  tagForeground,
  tagIcons,
  type Category,
} from "../sidebarModel";
import { TagContextMenu } from "../tags/TagMenu";
import { normalizeTag } from "../tagQuery";
import { Button } from "../ui/Button";
import { MenuIcon } from "../ui/MenuIcon";
import { Icon } from "../ui/Icon";
import { shortcutLabel } from "../ui/Kbd";
import { AddTagInput } from "./AddTagInput";
import { DrawingPreview } from "./DrawingPreview";
import { TimeBadge } from "./TimeBadge";
import "./views.css";

const hasDrawing = (note: Note) =>
  note.kind === "canvas" && note.elements.some((element) => !element.isDeleted);

function IconTip(props: { label: string; children: (p: Record<string, unknown>) => any }) {
  return (
    <Tooltip>
      <TooltipTrigger render={(part) => props.children(part)} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

/** All notes: a calm grid of note cards with filter, tags and times. */
export function Overview() {
  const app = useApp();
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  const visibleCategories = () => app.categories();
  const syncLabel = () => {
    const status = app.gitStatus();
    const shortcut = `(${shortcutLabel("Shift+G")})`;
    if (status?.remote && status.lastError)
      return `Last Git sync failed. Sync again ${shortcut}`;
    if (status?.pending)
      return `Sync ${status.pending} unsynced ${status.pending === 1 ? "note" : "notes"} with Git ${shortcut}`;
    return `Sync notes with Git ${shortcut}`;
  };
  const toggleFilter = (query: string) =>
    app.setFilter(app.filter() === query ? "" : query);

  return (
    <section class="overview scroll-on-move">
      <div class="overview-inner">
        <header class="overview-head">
          <div class="overview-title">
            <h1>All notes</h1>
            <p>
              {app.notes().length} {app.notes().length === 1 ? "note" : "notes"}
            </p>
          </div>
          <div class="overview-actions">
            <IconTip label={syncLabel()}>
              {(part) => (
                <Button
                  {...part}
                  variant="ghost"
                  size="icon"
                  class="sync-button"
                  data-pending={app.gitStatus()?.pending ? "" : undefined}
                  data-failed={app.gitStatus()?.lastError ? "" : undefined}
                  aria-label={syncLabel()}
                  disabled={!app.ready() || app.syncing()}
                  onClick={() => void app.syncNotes()}
                >
                  <Icon
                    icon={RefreshCw}
                    size={15}
                    class={app.syncing() ? "spin" : undefined}
                  />
                </Button>
              )}
            </IconTip>
            <IconTip label={`Import file (${shortcutLabel("Shift+O")})`}>
              {(part) => (
                <Button
                  {...part}
                  variant="ghost"
                  size="icon"
                  aria-label="Import file"
                  onClick={() => app.openImport()}
                >
                  <Icon icon={Upload} size={15} />
                </Button>
              )}
            </IconTip>
            <Button
              variant="secondary"
              size="md"
              disabled={!app.ready()}
              onClick={() => app.create("markdown")}
            >
              <Icon icon={FileText} size={14} /> Markdown
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={!app.ready()}
              onClick={() => app.create("canvas")}
            >
              <Icon icon={Plus} size={15} /> New canvas
            </Button>
          </div>
        </header>

        <Show when={app.indexProgress()}>
          {(progress) => (
            <button
              type="button"
              class="index-progress"
              role="status"
              onClick={() => app.showActivity()}
            >
              <Icon icon={Sparkles} size={13} /> {progress()}
            </button>
          )}
        </Show>

        <label class="overview-search">
          <Icon icon={Search} size={16} />
          <Input
            class="overview-search-input"
            value={app.filter()}
            onValueChange={(value: string) => app.setFilter(value)}
            aria-label="Filter notes"
            placeholder="Filter notes, #tags or created:2026-01-01"
          />
          <Show when={app.filter()}>
            <button
              type="button"
              class="overview-search-clear"
              aria-label="Clear filter"
              onClick={() => app.setFilter("")}
            >
              <Icon icon={X} size={13} />
            </button>
          </Show>
        </label>

        <Show when={!app.overviewResults().length}>
          <div class="overview-empty">
            <span class="overview-empty-icon">
              <Icon icon={LayoutGrid} size={20} />
            </span>
            <h2>
              {!app.ready()
                ? "Opening notes…"
                : app.filter()
                  ? "No matching notes"
                  : "Your notes will appear here"}
            </h2>
            <Show when={app.ready() && !app.filter()}>
              <p>Create a canvas, start a Markdown note, or import a file.</p>
            </Show>
          </div>
        </Show>

        <div class="note-grid">
          <For each={app.overviewResults()} keyed={(result) => result.note.id}>
            {(result) => {
              const note = () => result().note;
              const open = () =>
                app.open(
                  note().id,
                  app.filter() ? result().match?.id : undefined,
                );
              return (
                <article
                  class="note-card"
                  onClick={(event) => {
                    if (isCardBodyClick(event)) open();
                  }}
                >
                  <Show when={note().kind === "canvas"}>
                    <div class="note-card-preview">
                      <DrawingPreview
                        elements={note().elements}
                        files={note().files}
                        dark={app.appearance() === "dark"}
                      />
                    </div>
                  </Show>
                  <div class="note-card-body">
                    <div class="note-card-head">
                      <button
                        type="button"
                        class="note-card-title"
                        aria-label={`Open ${note().title}`}
                        onClick={open}
                      >
                        {note().title || "Untitled"}
                      </button>
                      <span class="note-badge note-kind">
                        {note().kind === "canvas" ? "Canvas" : "Markdown"}
                      </span>
                    </div>
                    <p
                      class="note-card-description"
                      title={noteSummary(note()) || undefined}
                    >
                      {noteDescription(note()) ||
                        preview(note()) ||
                        (hasDrawing(note()) ? "Canvas drawing" : "Empty note")}
                    </p>
                    <div class="note-card-tags">
                      <For
                        each={(note().tags ?? []).filter(
                          (tag) => !hidden().has(normalizeTag(tag)),
                        )}
                      >
                        {(tag) => {
                          const category = (): Category =>
                            app.categoriesByName().get(normalizeTag(tag)) ?? {
                              tag,
                              color: defaultTagColor(tag),
                              icon: "Tag",
                            };
                          const query = `#${tag}`;
                          return (
                            <span class="note-card-tag">
                              <TagContextMenu
                                tag={category()}
                                trigger={(part) => (
                                  <button
                                    {...part}
                                    type="button"
                                    class={`note-badge note-tag ${tagColorClass(category().color)} ${tagForeground(category().color)}`}
                                    aria-pressed={
                                      app.filter() === query ? "true" : "false"
                                    }
                                    onClick={() => toggleFilter(query)}
                                  >
                                    <Icon
                                      icon={tagIcons[category().icon]}
                                      size={11}
                                    />
                                    <TagText tag={tag} />
                                  </button>
                                )}
                                items={
                                  <>
                                    <MenuItem
                                      value="filter-tag"
                                      onSelect={() => toggleFilter(query)}
                                    >
                                      <MenuIcon
                                        icon={
                                          app.filter() === query ? FilterX : Filter
                                        }
                                      />
                                      {app.filter() === query
                                        ? "Clear tag filter"
                                        : "Show notes with this tag"}
                                    </MenuItem>
                                    <MenuItem
                                      value="remove-tag-from-note"
                                      disabled={!app.ready()}
                                      onSelect={() =>
                                        app.toggleTag(note().id, tag)
                                      }
                                    >
                                      <MenuIcon icon={X} />
                                      Remove tag from this note
                                    </MenuItem>
                                    <MenuSeparator />
                                  </>
                                }
                              />
                              <button
                                type="button"
                                class="note-card-tag-remove"
                                aria-label={`Remove tag ${tag} from ${note().title}`}
                                title="Remove tag from this note"
                                disabled={!app.ready()}
                                onClick={() => app.toggleTag(note().id, tag)}
                              >
                                <Icon icon={X} size={10} strokeWidth={2.5} />
                              </button>
                            </span>
                          );
                        }}
                      </For>
                      <AddTagInput
                        categories={visibleCategories()}
                        noteTags={note().tags ?? []}
                        disabled={!app.ready()}
                        onAdd={(tag) => app.tagNote(note().id, tag)}
                      />
                    </div>
                    <div class="note-card-meta">
                      <button
                        type="button"
                        class="note-badge note-date"
                        aria-label={`Filter by creation date ${noteCreationDate(note())}`}
                        aria-pressed={
                          app.filter() === `created:${noteCreationDate(note())}`
                            ? "true"
                            : "false"
                        }
                        onClick={() =>
                          toggleFilter(`created:${noteCreationDate(note())}`)
                        }
                      >
                        <time datetime={noteCreationDate(note())}>
                          {noteCreationDate(note())}
                        </time>
                      </button>
                      <TimeBadge
                        label="Modified"
                        icon={History}
                        value={note().updated}
                      />
                      <Show when={app.lastOpened()[note().id]}>
                        {(opened) => (
                          <TimeBadge label="Opened" icon={Eye} value={opened()} />
                        )}
                      </Show>
                    </div>
                  </div>
                </article>
              );
            }}
          </For>
        </div>
      </div>
    </section>
  );
}
