/** @jsxImportSource @solidjs/web */
import { Eye, History } from "lucide";
import { createMemo, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { hasDrawing, noteCreationDate, noteDescription, noteSummary, preview, type Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/properties/tagQuery";
import { NoteTags } from "@itonox/properties/ui/NoteTags";
import { readTags } from "@itonox/properties/model";
import { PropertyBadges } from "@itonox/properties/PropertyBadges";
import { TimeBadge } from "./TimeBadge";

/**
 * A note card's metadata: AI description (or a content preview), tags,
 * property badges and dates (created, modified, opened in that order), each
 * shown per its `showOnCard` setting. Clicking a filterable item toggles its
 * filter.
 */
export function CardMetadata(props: {
  note: Note;
  /** Normalized tags never shown on cards. */
  hiddenTags: ReadonlySet<string>;
  isActive: (term: string) => boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const shown = createMemo(
    () => new Set(app.propertyDefinitions().filter((def) => def.showOnCard).map((def) => def.id)),
  );
  // The AI description already fills the description line, so it never
  // repeats as a badge.
  const badgeDefs = createMemo(() =>
    app.propertyDefinitions().filter((def) => def.id !== "ai-description"),
  );
  const tags = () =>
    shown().has("tags")
      ? readTags(props.note).filter((tag) => !props.hiddenTags.has(normalizeTag(tag)))
      : [];
  const created = () => noteCreationDate(props.note);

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
        definitions={badgeDefs()}
        isActive={props.isActive}
        onFilter={props.onFilter}
      />
      <div class="note-card-meta">
        <Show when={shown().has("created")}>
          <button
            type="button"
            class="note-badge note-date"
            aria-label={`Filter by creation date ${created()}`}
            aria-pressed={props.isActive(`created:${created()}`) ? "true" : "false"}
            onClick={() => props.onFilter(`created:${created()}`)}
          >
            <time datetime={created()}>{created()}</time>
          </button>
        </Show>
        <Show when={shown().has("modified")}>
          <TimeBadge label="Modified" icon={History} value={props.note.updated} />
        </Show>
        <Show when={shown().has("opened") && app.lastOpened()[props.note.id]}>
          {(opened) => <TimeBadge label="Opened" icon={Eye} value={opened()} />}
        </Show>
      </div>
    </>
  );
}
