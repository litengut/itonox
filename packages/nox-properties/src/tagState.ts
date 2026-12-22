import { createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import type { Form } from "@nox/core/extensions";
import type { Note } from "@nox/core/notes";
import { withProp, type Property, type PropertyCatalog } from "@nox/core/properties";
import { hasTag, parseTags, readTags, withTags } from "@nox/query/tags";
import { normalizeTag } from "@nox/query/tagQuery";
import {
  parseHiddenOverviewTags,
  sidebarTags,
  tagOptionsOf,
  withRenamedTagOption,
  withTagOption,
  withoutTagOption,
  type SidebarTag,
  type TagAppearance,
} from "./tags";

/** What the tags need from the app: a small, explicit surface instead of the store. */
export type TagHost = {
  /** The notes (reactive). */
  notes: Accessor<Note[]>;
  /** The current notes, always up to date (not the signal). */
  latestNotes: () => Note[];
  /** The property catalog; tag looks live in the options of its `tags` property. */
  catalog: Pick<PropertyCatalog, "get">;
  commit: (next: Note[]) => void;
  update: (id: string, change: (note: Note) => Note) => void;
  ask: (form: Form) => void;
  /** Saves a changed property definition. */
  saveProperty: (property: Property) => void;
  /** Writes the property config, which holds the hidden Overview tags. */
  persistProperties: () => void;
  /** The Overview filter. */
  filter: Accessor<string>;
  setFilter: (value: string) => void;
};

/**
 * The library's tags: their options and looks, adding, renaming and deleting
 * them, tagging notes, and the tags hidden on Overview cards. Create it inside
 * the store's owner (it creates a memo).
 */
export function createTagState(host: TagHost) {
  // Plain mirror: signal writes apply after a flush; handlers read this.
  let hiddenOverviewTagsNow: string[] = [];

  const [copiedTag, setCopiedTag] = createSignal<SidebarTag | null>(null);
  const [editingTag, setEditingTag] = createSignal<string | null>(null);
  const [hiddenOverviewTags, setHiddenOverviewTagsSignal] = createSignal(
    hiddenOverviewTagsNow,
  );

  const sameTag = (a: SidebarTag, b: SidebarTag) =>
    a.name === b.name && a.color === b.color && a.icon === b.icon;
  let tagsSource: readonly Note[] = [];
  let tagsFrom: readonly unknown[] = [];
  const tagOptions = createMemo<SidebarTag[]>((prev) => {
    const list = host.notes();
    const options = tagOptionsOf(host.catalog.get("tags")?.property);
    const source = tagsSource;
    const from = tagsFrom;
    tagsSource = list;
    tagsFrom = options;
    // Typing in a note leaves every note's tags as they were.
    if (
      prev &&
      (options === from || (options.length === 0 && from.length === 0)) &&
      source.length === list.length &&
      list.every(
        (item, index) =>
          item === source[index] || item.properties.tags === source[index]!.properties.tags,
      )
    ) {
      return prev;
    }
    const next = sidebarTags(list, options);
    if (
      prev &&
      prev.length === next.length &&
      prev.every((item, i) => sameTag(item, next[i]!))
    ) {
      return prev;
    }
    return next;
  });
  const tagOptionsByName = createMemo(
    () => new Map(tagOptions().map((item) => [normalizeTag(item.name), item])),
  );

  /** The tags hidden on Overview cards, always up to date (not the signal). */
  const latestHiddenOverviewTags = () => hiddenOverviewTagsNow;
  /** Takes the hidden tags of a loaded property config; `publishHidden` shows them. */
  function loadHidden(value: unknown) {
    hiddenOverviewTagsNow = parseHiddenOverviewTags(value);
  }
  function publishHidden() {
    setHiddenOverviewTagsSignal(hiddenOverviewTagsNow);
  }
  function setHiddenOverviewTags(tags: string[]) {
    hiddenOverviewTagsNow = tags;
    setHiddenOverviewTagsSignal(tags);
    host.persistProperties();
  }

  /** Replaces the tags property's options. Tag looks live only there. */
  function writeTagOptions(change: (property: Property) => Property) {
    const property = host.catalog.get("tags")?.property;
    if (property) host.saveProperty(change(property));
  }

  function promptAddTag() {
    host.ask({
      title: "Add tag",
      label: "Tag name",
      detail: "Use a slash to nest tags, as in projects/alpha.",
      value: "",
      confirm: (value) => {
        if (value.includes(",")) throw new Error("Enter one tag name.");
        addTag(value);
      },
    });
  }

  function addTag(value: string, look?: TagAppearance) {
    const [tag] = parseTags(value);
    if (!tag) throw new Error("Enter a tag name.");
    if (tagOptions().some((item) => item.name.toLowerCase() === tag.toLowerCase()))
      throw new Error("This tag already exists.");
    writeTagOptions((def) => withTagOption(def, tag, look));
  }

  function deleteTag(tag: string) {
    const key = tag.toLowerCase();
    const count = host.latestNotes().filter((item) => hasTag(item, tag)).length;
    host.ask({
      title: "Delete tag",
      label: "",
      value: "",
      detail: count
        ? `Remove “${tag}” from the sidebar and ${count} ${
            count === 1 ? "note" : "notes"
          }? Your notes stay in the library.`
        : `Remove “${tag}” from the sidebar?`,
      confirmLabel: "Delete tag",
      destructive: true,
      confirm: () => {
        if (count) {
          const modified = Date.now();
          host.commit(
            host.latestNotes().map((item) =>
              hasTag(item, tag)
                ? withProp(
                    withTags(
                      item,
                      readTags(item).filter(
                        (value) => value.toLowerCase() !== key,
                      ),
                    ),
                    "modified",
                    modified,
                  )
                : item,
            ),
          );
        }
        writeTagOptions((def) => withoutTagOption(def, tag));
        if (editingTag()?.toLowerCase() === key) setEditingTag(null);
        if (host.filter().toLowerCase() === `#${key}`) host.setFilter("");
      },
    });
  }

  /** Renames a tag on every note and the sidebar, keeping its look. Returns the new name. */
  function renameTagTo(tag: string, value: string) {
    const existing = tagOptions().find(
      (item) => item.name.toLowerCase() === tag.toLowerCase(),
    );
    if (!existing) throw new Error(`No tag named “${tag}”.`);
    tag = existing.name;
    const [next] = parseTags(value);
    if (!next) throw new Error("Enter a tag name.");
    if (value.includes(",")) throw new Error("Enter one tag name.");
    const key = tag.toLowerCase();
    const nextKey = next.toLowerCase();
    if (nextKey === key) return tag;
    if (tagOptions().some((item) => item.name.toLowerCase() === nextKey))
      throw new Error(`A tag named “${next}” already exists.`);
    if (host.latestNotes().some((item) => hasTag(item, tag))) {
      const modified = Date.now();
      host.commit(
        host.latestNotes().map((item) =>
          hasTag(item, tag)
            ? withProp(
                withTags(
                  item,
                  readTags(item).map((value) =>
                    value.toLowerCase() === key ? next : value,
                  ),
                ),
                "modified",
                modified,
              )
            : item,
        ),
      );
    }
    // The option moves to the new name with its look, so a default color stays put.
    const oldTag = normalizeTag(tag);
    const newTag = normalizeTag(next);
    writeTagOptions((def) => withRenamedTagOption(def, tag, next));
    const hidden = hiddenOverviewTagsNow;
    if (hidden.includes(oldTag))
      setHiddenOverviewTags(
        hidden.map((item) => (item === oldTag ? newTag : item)),
      );
    if (editingTag()?.toLowerCase() === key) setEditingTag(next);
    if (host.filter().toLowerCase() === `#${key}`) host.setFilter(`#${next}`);
    return next;
  }

  /** Asks for a new name; renames the tag on every note and keeps its look. */
  function renameTag(tag: string, onRenamed?: (tag: string) => void) {
    if (!tagOptionsByName().has(normalizeTag(tag))) return;
    host.ask({
      title: "Rename tag",
      label: "New tag name",
      detail:
        "This changes the tag in the sidebar and on every note that uses it.",
      value: tag,
      confirmLabel: "Rename",
      confirm: (value) => {
        const next = renameTagTo(tag, value);
        if (next !== tag) onRenamed?.(next);
      },
    });
  }

  function editTag(id: string, tag: string, remove: boolean | "toggle") {
    const key = normalizeTag(tag);
    host.update(id, (item) => {
      const current = readTags(item);
      const has = hasTag(item, tag);
      if (remove !== "toggle" && remove !== has) return item;
      const next = has
        ? current.filter((value) => normalizeTag(value) !== key)
        : [...current, tag];
      return withTags(item, next);
    });
  }

  function toggleTag(id: string, tag: string) {
    editTag(id, tag, "toggle");
  }

  function tagNote(id: string, tag: string) {
    editTag(id, tag, false);
  }

  return {
    tagOptions,
    tagOptionsByName,
    promptAddTag,
    deleteTag,
    renameTag,
    renameTagTo,
    addTag,
    toggleTag,
    tagNote,
    copiedTag,
    setCopiedTag,
    editingTag,
    setEditingTag,
    hiddenOverviewTags,
    setHiddenOverviewTags,
    latestHiddenOverviewTags,
    loadHidden,
    publishHidden,
  };
}

export type TagState = ReturnType<typeof createTagState>;
