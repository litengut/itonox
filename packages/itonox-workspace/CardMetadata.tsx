/** @jsxImportSource @solidjs/web */
import { Eye, History } from "lucide";
import { createMemo, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { hasDrawing } from "@itonox/canvas/data";
import {
  isKind,
  type Note,
  noteCreationDate,
  noteModified,
  notePreview,
} from "@itonox/core/notes";
import { noteDescription, noteSummary } from "@itonox/agent/aiIndex";
import { readTags } from "@itonox/query/tags";
import { normalizeTag } from "@itonox/query/tagQuery";
import { NoteTags } from "@itonox/properties/ui/NoteTags";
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
    () => new Set(app.properties.visible().filter(({ property }) => property.showOnCard).map(({ property }) => property.id)),
  );
  // The AI description already fills the description line, so it never
  // repeats as a badge.
  const badgeDefs = createMemo(() =>
    app.properties.visible().filter(({ property }) => property.id !== "description"),
  );
  const tags = () =>
    shown().has("tags")
      ? readTags(props.note).filter((tag) => !props.hiddenTags.has(normalizeTag(tag)))
      : [];
  const created = () => noteCreationDate(props.note);

  return (
    <>
      <p
        class="line-clamp-2 text-[12.5px] leading-[1.45] wrap-anywhere text-surface-muted"
        title={noteSummary(props.note) || undefined}>
        {noteDescription(props.note) ||
          notePreview(props.note) ||
          (isKind(props.note, "canvas") && hasDrawing(props.note)
            ? "Canvas drawing"
            : "Empty note")}
      </p>
      <NoteTags
        note={props.note}
        tags={tags()}
        onTagClick={(tag) => props.onFilter(`#${tag}`)}
        isFilterActive={(tag) => props.isActive(`#${tag}`)}
      />
      <PropertyBadges
        note={props.note}
        entries={badgeDefs()}
        isActive={props.isActive}
        onFilter={props.onFilter}
      />
      <div class="flex flex-wrap items-center gap-[5px] pt-0.5">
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
          <TimeBadge label="Modified" icon={History} value={noteModified(props.note)} />
        </Show>
        <Show when={shown().has("opened") && app.lastOpened()[props.note.id]}>
          {(opened) => <TimeBadge label="Opened" icon={Eye} value={opened()} />}
        </Show>
      </div>
    </>
  );
}
