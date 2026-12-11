/** @jsxImportSource @solidjs/web */
import { Check } from "lucide";
import { createMemo, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { parseTags } from "@itonox/notes";
import { tagIcons, type Category } from "../sidebarModel";
import { tagParentSources } from "../tagParents";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { fieldInput } from "@itonox/ui/styles";
import { splitDataTag } from "../dataTags";
import { TagColorPicker } from "./TagMenu";

/** Show as: Auto (the tree decides), Folder (always) or Tag (never a folder). */
export const showAsChoices = [
  {
    label: "Auto",
    value: undefined,
    title: "Become a folder when the tag splits notes cleanly",
  },
  { label: "Folder", value: true, title: "Always group its notes into a folder" },
  { label: "Tag", value: false, title: "Never become a folder; stay a plain tag" },
] as const;

/** A labeled row of mutually exclusive buttons, such as Show as. */
export function ChoiceRow<T>(props: {
  label: string;
  hint: string;
  choices: readonly { label: string; value: T; title?: string }[];
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div class="flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
      <div>
        <p class="m-0 text-[13px] font-medium">{props.label}</p>
        <p class="mt-0.5 mb-0 text-xs text-surface-muted">{props.hint}</p>
      </div>
      <div class="flex flex-none gap-1" role="group" aria-label={props.label}>
        <For each={props.choices}>
          {(choice) => {
            const selected = () => props.value === choice.value;
            return (
              <Button
                variant={selected() ? "secondary" : "outline"}
                size="sm"
                aria-pressed={selected() ? "true" : "false"}
                title={choice.title}
                onClick={() => props.onPick(choice.value)}
              >
                {choice.label}
              </Button>
            );
          }}
        </For>
      </div>
    </div>
  );
}

/**
 * A tag's color, icon and Show as setting. Shared by the Customize tag dialog
 * and the Tags section of Settings; changes apply right away.
 */
export function TagEditor(props: { tag: Category }) {
  const app = useApp();
  const keySetting = () =>
    app.dataTagSettingsByKey().get(splitDataTag(props.tag.tag)?.key ?? "");
  return (
    <>
      <TagColorPicker
        value={props.tag.color}
        onPick={(color) => app.setTagAppearance(props.tag.tag, { color })}
      />
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Tag icons">
        <For each={app.tagIconNames}>
          {(name) => (
            <Button
              variant={props.tag.icon === name ? "secondary" : "outline"}
              size="sm"
              aria-pressed={props.tag.icon === name ? "true" : "false"}
              onClick={() => app.setTagAppearance(props.tag.tag, { icon: name })}
            >
              <Icon icon={tagIcons[name]} size={14} />
              {name}
              <Show when={props.tag.icon === name}>
                <Icon icon={Check} size={12} />
              </Show>
            </Button>
          )}
        </For>
      </div>
      <ChoiceRow
          label="Show as"
          hint={
            keySetting()?.folder !== undefined && props.tag.folder === undefined
              ? `Group notes with this tag into a folder in tree queries and synced folders. Auto follows the ${keySetting()!.key} setting (${keySetting()!.folder ? "Folder" : "Tag"}).`
              : "Group notes with this tag into a folder in tree queries and synced folders."
          }
          choices={showAsChoices}
          value={props.tag.folder}
          onPick={(folder) => app.setTagAppearance(props.tag.tag, { folder })}
        />
      <ParentsRow tag={props.tag} />
    </>
  );
}

/**
 * Parent tags: where this tag nests in tree queries. Extensions add parents
 * of their own (a sync's notebook and section group of synced sections).
 */
function ParentsRow(props: { tag: Category }) {
  const app = useApp();
  const derived = createMemo(() => {
    const tag = normalizeTag(props.tag.tag);
    return tagParentSources().flatMap((source) => {
      const parents = source.parents(app.notes()).get(tag);
      return parents?.length ? [{ label: source.label, parents }] : [];
    });
  });
  const synced = () => [...new Set(derived().flatMap((entry) => entry.parents))];
  function save(value: string) {
    const own = normalizeTag(props.tag.tag);
    const parents = parseTags(value).filter((tag) => tag !== own);
    app.setTagAppearance(props.tag.tag, {
      parents: parents.length ? parents : undefined,
    });
  }
  return (
    <label class="flex flex-col gap-1.5 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
      <span class="m-0 text-[13px] font-medium">Parent tags</span>
      <span class="m-0 text-xs text-surface-muted">
        Nest this tag under these tags in tree queries, like a section in a
        notebook. A note sits under the parent it also carries. Separate with
        commas.
        <For each={derived()}>
          {(entry) => (
            <>
              {" "}From {entry.label}: {entry.parents.join(", ")}.
            </>
          )}
        </For>
      </span>
      <input
        class={fieldInput}
        value={(props.tag.parents ?? []).join(", ")}
        placeholder={synced().length ? synced().join(", ") : "e.g. projects"}
        spellcheck={false}
        onChange={(event) => save(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}
