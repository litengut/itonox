/** @jsxImportSource @solidjs/web */
import { Eye, History } from "lucide";
import { createMemo, For, Match, Switch } from "solid-js";
import { useApp } from "@itonox/core/context";
import { noteCreationDate, noteDescription, noteSummary, preview, type Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { NoteTags } from "@itonox/tags/ui/NoteTags";
import { readTags } from "@itonox/tags/properties/model";
import { PropertyBadges } from "@itonox/tags/properties/PropertyBadges";
import { cardLayout, type CardDateId } from "./cardLayout";
import { TimeBadge } from "./TimeBadge";

const hasDrawing = (note: Note) =>
  note.kind === "canvas" && note.elements.some((element) => !element.isDeleted);

function CardDate(props: {
  id: CardDateId;
  note: Note;
  isActive: (term: string) => boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const created = () => noteCreationDate(props.note);
  return (
    <Switch>
      <Match when={props.id === "created"}>
        <button
          type="button"
          class="note-badge note-date"
          aria-label={`Filter by creation date ${created()}`}
          aria-pressed={props.isActive(`created:${created()}`) ? "true" : "false"}
          onClick={() => props.onFilter(`created:${created()}`)}
        >
          <time datetime={created()}>{created()}</time>
        </button>
      </Match>
      <Match when={props.id === "modified"}>
        <TimeBadge label="Modified" icon={History} value={props.note.updated} />
      </Match>
      <Match when={props.id === "opened" && app.lastOpened()[props.note.id]}>
        {(opened) => <TimeBadge label="Opened" icon={Eye} value={opened()} />}
      </Match>
    </Switch>
  );
}

/**
 * A note card's metadata: AI description (or a content preview), tags,
 * property badges and dates, each shown per its `showOnCard` setting.
 * Clicking a filterable item toggles its filter.
 */
export function CardMetadata(props: {
  note: Note;
  /** Normalized tags never shown on cards. */
  hiddenTags: ReadonlySet<string>;
  isActive: (term: string) => boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const layout = createMemo(() => cardLayout(app.propertyDefinitions()));
  const tags = () =>
    layout().tags
      ? readTags(props.note).filter((tag) => !props.hiddenTags.has(normalizeTag(tag)))
      : [];

  return (
    <>
      <p class="note-card-description" title={noteSummary(props.note) || undefined}>
        {noteDescription(props.note) ||
          preview(props.note) ||
          (hasDrawing(props.note) ? "Canvas drawing" : "Empty note")}
      </p>
      <NoteTags
        note={props.note}
        tags={tags()}
        onTagClick={(tag) => props.onFilter(`#${tag}`)}
        isFilterActive={(tag) => props.isActive(`#${tag}`)}
      />
      <PropertyBadges
        note={props.note}
        definitions={layout().badges}
        isActive={props.isActive}
        onFilter={props.onFilter}
      />
      <div class="note-card-meta">
        <For each={layout().dates}>
          {(id) => (
            <CardDate
              id={id}
              note={props.note}
              isActive={props.isActive}
              onFilter={props.onFilter}
            />
          )}
        </For>
      </div>
    </>
  );
}
