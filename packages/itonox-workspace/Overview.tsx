/** @jsxImportSource @solidjs/web */
import { Input } from "@ui-sdk/solid/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import {
  Eye,
  FileText,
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
import { useApp } from "@itonox/core/context";
import { pickSyncProvider, syncProviders } from "@itonox/core/extensions";
import { isCardBodyClick } from "./cardClick";
import { noteCreationDate, noteDescription, noteKindLabels, noteSummary, preview, type Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { shortcutLabel } from "@itonox/ui/Kbd";
import { DrawingPreview } from "@itonox/canvas/DrawingPreview";
import { NoteTags } from "@itonox/tags/ui/NoteTags";
import { readTags } from "@itonox/tags/properties/model";
import { PropertyBadges } from "@itonox/tags/properties/PropertyBadges";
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
  // The library's sync (the sync footer's choice with no note open).
  const sync = createMemo(() => pickSyncProvider(syncProviders(), undefined));
  const syncLabel = () => {
    const provider = sync();
    if (!provider) return "";
    const status = provider.status();
    return `Sync with ${provider.label} · ${status.label}`;
  };
  const showOnCard = (id: string) =>
    app.propertyDefinitions().find(def => def.id === id)?.showOnCard === true;
  const toggleFilter = (query: string) =>
    app.setFilter(app.filter() === query ? "" : query);

  return (
    <section class="overview rail-scroll">
      <div class="overview-inner">
        <header class="overview-head">
          <div class="overview-title">
            <h1>All notes</h1>
            <p>
              {app.notes().length} {app.notes().length === 1 ? "note" : "notes"}
            </p>
          </div>
          <div class="overview-actions">
            <Show when={sync()}>
              {(provider) => (
                <IconTip label={syncLabel()}>
                  {(part) => (
                    <Button
                      {...part}
                      variant="ghost"
                      size="icon"
                      class="sync-button"
                      data-pending={provider().status().dot === "warning" ? "" : undefined}
                      data-failed={provider().status().dot === "danger" ? "" : undefined}
                      aria-label={syncLabel()}
                      disabled={!app.ready() || app.syncing() || provider().status().busy}
                      onClick={() => void provider().sync()}
                    >
                      <Icon
                        icon={RefreshCw}
                        size={15}
                        class={app.syncing() || provider().status().busy ? "spin" : undefined}
                      />
                    </Button>
                  )}
                </IconTip>
              )}
            </Show>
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
            placeholder="Search notes, #tags or properties like status:done"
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
                        {noteKindLabels[note().kind]}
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
                    <NoteTags
                      note={note()}
                      tags={
                        showOnCard("tags")
                          ? readTags(note()).filter(
                              (tag) => !hidden().has(normalizeTag(tag)),
                            )
                          : []
                      }
                      onTagClick={(tag) => toggleFilter(`#${tag}`)}
                      isFilterActive={(tag) => app.filter() === `#${tag}`}
                    />
                    <PropertyBadges
                      note={note()}
                      isActive={(term) => app.filter() === term}
                      onFilter={toggleFilter}
                    />
                    <div class="note-card-meta">
                      <Show when={showOnCard("created")}>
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
                      </Show>
                      <Show when={showOnCard("modified")}>
                      <TimeBadge
                        label="Modified"
                        icon={History}
                        value={note().updated}
                      />
                      </Show>
                      <Show when={showOnCard("opened") && app.lastOpened()[note().id]}>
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
