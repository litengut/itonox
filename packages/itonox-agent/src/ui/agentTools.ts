import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ToolArgs, ToolCall, ToolName } from "@itonox/agent/tools";
import { itonox } from "@itonox/core/bridge";
import { exportTargets, syncProviders } from "@itonox/core/extensions";
import { settingsSections } from "@itonox/core/settingsSections";
import { insertInteractiveEmbed } from "@itonox/interactive/renderer/embed";
import {
  compileSource,
  readDiagnostics,
} from "@itonox/interactive/renderer/runtime";
import { trustSource } from "@itonox/interactive/renderer/trust";
import {
  activityTabId,
  cleanTitle,
  elementText,
  newNote,
  noteDescription,
  parseTags,
  preview,
  type Note,
} from "@itonox/notes";
import { searchNotes } from "@itonox/tags/noteSearch";
import {
  tagHues,
  tagShades,
  type Category,
  type TagColor,
} from "@itonox/tags/sidebarModel";
import { normalizeTag, parseTagQuery } from "@itonox/tags/tagQuery";
import {
  managedTags,
  managingGroup,
  stripManagedTags,
} from "@itonox/tags/tagGroups";
import {
  asList,
  findOptionByName,
  isEmptyValue,
} from "@itonox/tags/properties/edit";
import {
  isChoice,
  isReadOnlyProperty,
  readProperty,
  readTags,
  validValue,
  withProperty,
} from "@itonox/tags/properties/model";
import type {
  PropertyDefinition,
  PropertyValue,
  Scalar,
} from "@itonox/tags/properties/types";
import {
  activeSpace as activeSpaceOf,
  spaceIcons,
  spaceTabIds,
  type SpaceIcon,
  type SpacesState,
} from "@itonox/core/spaces";
import { createCanvasTools } from "./canvasTools";
import type { AppStore } from "@itonox/core/register";
import type { TagAppearance } from "./types";

export type ToolDeps = {
  app: AppStore;
  /** Untracked, always-current reads (Solid batches signal writes). */
  activeId: () => string | null;
  spaces: () => SpacesState;
  api: () => ExcalidrawImperativeAPI | null;
  settingsOpen: () => boolean;
  categories: () => Category[];
  hiddenTags: () => string[];
  /** Opens the canvas if needed and resolves with its live API. */
  waitForCanvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Runs a task once Claude's turn ends. */
  afterTurn: (task: () => void) => void;
  /** Records a note a tool read or changed on the running chat. */
  touchNote?: (noteId: string) => void;
};

type Handlers = {
  [T in ToolName]: (args: ToolArgs[T]) => unknown;
};

const tagColorPattern = new RegExp(
  `^(${tagHues.join("|")})-(${tagShades.join("|")})$`,
);

const hasTagOrChild = (note: Note, tag: string) => {
  const key = tag.toLowerCase();
  return readTags(note).some((value) => {
    const lower = value.toLowerCase();
    return lower === key || lower.startsWith(key + "/");
  });
};

/** A note's set property values by key, with option names instead of IDs. */
function readableProperties(note: Note, defs: readonly PropertyDefinition[]) {
  const values: Record<string, PropertyValue> = {};
  for (const def of defs) {
    if (def.type === "automatic") continue;
    const value = readProperty(note, def);
    if (value === undefined || isEmptyValue(value)) continue;
    const name = (item: Scalar) =>
      def.options?.find((option) => option.id === item)?.name ?? item;
    values[def.key] = isChoice(def)
      ? Array.isArray(value)
        ? value.map(name)
        : name(value)
      : value;
  }
  return values;
}

function summary(note: Note, defs: readonly PropertyDefinition[]) {
  return {
    id: note.id,
    title: note.title,
    kind: note.kind,
    properties: readableProperties(note, defs),
    updated: new Date(note.updated).toISOString(),
    description: noteDescription(note),
  };
}

/**
 * The handler for tool calls from Claude. Tools act on the live app, the same
 * way the user's clicks do, so Claude can do anything the user can.
 */
export function createToolHandler(deps: ToolDeps) {
  const { app } = deps;
  const notes = () => app.latestNotes();
  const canvasTools = createCanvasTools();

  /** The note a tool targets: the given ID, else the open note. */
  function noteOf(id?: string) {
    const target = id ?? deps.activeId();
    if (!target || target === activityTabId)
      throw new Error("No note is open. Pass a noteId.");
    const note = notes().find((item) => item.id === target);
    if (!note) throw new Error("No note has that ID.");
    deps.touchNote?.(note.id);
    return note;
  }
  function markdownNote(id?: string) {
    const note = noteOf(id);
    if (note.kind !== "markdown")
      throw new Error(
        note.kind === "canvas"
          ? "That note is a canvas. Use the canvas tools."
          : "That note is an interactive note. Use the interactive note tools.",
      );
    return note;
  }
  function interactiveNote(id?: string) {
    const note = noteOf(id);
    if (note.kind !== "interactive" || !note.interactive)
      throw new Error(
        `That note is a ${note.kind} note, not an interactive note.`,
      );
    return note;
  }
  const setMarkdown = (id: string, change: (text: string) => string) =>
    app.update(id, (item) => {
      // Solid blocks the assistant writes wait for the user's approval.
      const markdown = change(item.markdown);
      return { ...item, markdown, updated: Date.now() };
    });
  const canvas = (id?: string) => deps.waitForCanvas(noteOf(id).id);
  function spaceOf(id: string) {
    const space = deps.spaces().spaces.find((item) => item.id === id);
    if (!space) throw new Error("No space has that ID.");
    return space;
  }
  function spaceIcon(icon: string | undefined) {
    if (icon === undefined) return undefined;
    if (!(spaceIcons as readonly string[]).includes(icon))
      throw new Error(
        `Unknown space icon. Use one of: ${spaceIcons.join(", ")}.`,
      );
    return icon as SpaceIcon;
  }
  const definitions = () => app.propertyDefinitions();
  const brief = (note: Note) => summary(note, definitions());

  /** A property by ID, key or display name. */
  function propertyOf(ref: string | undefined) {
    const defs = definitions();
    const key = (ref ?? "").trim().toLowerCase();
    const def =
      defs.find((item) => item.id === ref) ??
      defs.find(
        (item) =>
          item.key.toLowerCase() === key || item.name.toLowerCase() === key,
      );
    if (!def)
      throw new Error(
        `No property “${ref ?? ""}”. Properties: ${defs
          .map((item) => item.key)
          .join(", ")}.`,
      );
    return def;
  }
  function writableProperty(ref: string) {
    const def = propertyOf(ref);
    if (isReadOnlyProperty(def)) throw new Error(`${def.name} is set automatically.`);
    return def;
  }
  const expected = (def: PropertyDefinition) =>
    def.id === "tags"
      ? "an array of tag names"
      : def.type === "array"
      ? `an array of ${def.itemType} values`
      : def.type === "multi-select"
      ? "an array of option IDs or names"
      : def.type === "select"
      ? "one option ID or name"
      : def.type === "date"
      ? "a YYYY-MM-DD date"
      : def.type === "checkbox"
      ? "true or false"
      : def.type === "number"
      ? "a number"
      : def.type === "url"
      ? "an http(s) link"
      : "text";
  /** Tag names, respecting the owning extension. */
  function cleanTags(note: Note | undefined, values: readonly Scalar[]) {
    const parsed = parseTags(values.map(String).join(","));
    return stripManagedTags(parsed, managedTags(notes()), note);
  }
  /** An option ID for an ID or name; a new name becomes an option. */
  function choiceId(def: PropertyDefinition, item: Scalar, create = true) {
    if (typeof item !== "string")
      throw new Error(`${def.name} takes ${expected(def)}.`);
    const current = propertyOf(def.id);
    const option =
      current.options?.find((o) => o.id === item) ??
      findOptionByName(current, item) ??
      (create ? app.addPropertyOption(def.id, item) : null);
    if (!option && create)
      throw new Error(`Could not add “${item}” to ${def.name}.`);
    return option?.id;
  }
  /** Turns an agent's value into the stored form for `def`. */
  function storedValue(
    def: PropertyDefinition,
    note: Note | undefined,
    value: PropertyValue | null | undefined,
  ): PropertyValue | undefined {
    if (value === null || value === undefined) return undefined;
    let next: PropertyValue;
    if (def.id === "tags") next = cleanTags(note, asList(value));
    else if (def.type === "select") {
      if (Array.isArray(value))
        throw new Error(`${def.name} takes ${expected(def)}.`);
      next = choiceId(def, value)!;
    } else if (def.type === "multi-select")
      next = [...new Set(asList(value).map((item) => choiceId(def, item)!))];
    else next = value;
    if (Array.isArray(next) && !next.length) return undefined;
    if (!validValue(propertyOf(def.id), next))
      throw new Error(`${def.name} takes ${expected(def)}.`);
    return next;
  }
  /** Applies initial property values to a new note. */
  function withValues(note: Note, values?: Record<string, PropertyValue>) {
    let next = note;
    for (const [ref, value] of Object.entries(values ?? {})) {
      const def = writableProperty(ref);
      const stored = storedValue(def, next, value);
      if (stored !== undefined) next = withProperty(next, def.id, stored);
    }
    return next;
  }
  function describeProperty(def: PropertyDefinition, all: Note[]) {
    const hidden = new Set(deps.hiddenTags());
    const counts = new Map<string, number>();
    if (isChoice(def))
      for (const note of all)
        for (const item of asList(readProperty(note, def))) {
          const key = String(item).toLowerCase();
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    const managed = managedTags(def.id === "tags" ? all : []);
    const options =
      def.id === "tags"
        ? app
            .categories()
            .filter((category) => !category.automatic)
            .map((category) => ({
              name: category.tag,
              color: category.color,
              icon: category.icon,
              folder: category.folder,
              notes: all.filter((note) => hasTagOrChild(note, category.tag))
                .length,
              managedBy: managingGroup(category.tag, managed)?.name,
              hiddenOnCards:
                hidden.has(normalizeTag(category.tag)) || undefined,
            }))
        : def.options?.map((option) => ({
            id: option.id,
            name: option.name,
            color: option.color,
            icon: option.icon,
            notes: counts.get(option.id.toLowerCase()) ?? 0,
          }));
    return {
      id: def.id,
      key: def.key,
      name: def.name,
      type: def.type,
      itemType: def.itemType,
      builtIn: def.builtIn,
      readOnly: isReadOnlyProperty(def),
      icon: def.icon,
      showOnCard: !!def.showOnCard,
      hideWhenEmpty: def.hideWhenEmpty,
      options,
    };
  }
  function checkLook(color?: string, icon?: string) {
    if (color !== undefined && !tagColorPattern.test(color))
      throw new Error(
        `Use a color like sky-500: hues ${tagHues.join(
          ", ",
        )}; shades ${tagShades.join(", ")}.`,
      );
    if (
      icon !== undefined &&
      !(app.tagIconNames as readonly string[]).includes(icon)
    )
      throw new Error(
        `Unknown icon. Use one of: ${app.tagIconNames.join(", ")}.`,
      );
  }
  function setHiddenOnCards(tag: string, hide: boolean) {
    const key = normalizeTag(tag);
    const hidden = deps.hiddenTags().filter((item) => item !== key);
    app.setHiddenOverviewTags(hide ? [...hidden, key] : hidden);
  }

  /** Clears an option from every note, then removes it from its property. */
  function deleteOption(id: string, optionId: string) {
    const updated = Date.now();
    let changed = false;
    const next = notes().map((note) => {
      const value = note.properties?.[id];
      if (
        value !== optionId &&
        !(Array.isArray(value) && value.includes(optionId))
      )
        return note;
      changed = true;
      const kept = Array.isArray(value)
        ? value.filter((item) => item !== optionId)
        : [];
      return {
        ...withProperty(note, id, kept.length ? kept : undefined),
        updated,
      };
    });
    if (changed) app.commit(next);
    const def = propertyOf(id);
    app.saveProperty({
      ...def,
      options: def.options?.filter((item) => item.id !== optionId),
    });
  }

  function categoryOf(tag: string) {
    const key = normalizeTag(tag);
    return app.categories().find((item) => normalizeTag(item.tag) === key);
  }

  const handlers: Handlers = {
    get_app_state: () => {
      const state = deps.spaces();
      const space = activeSpaceOf(state);
      const all = notes();
      const byId = new Map(all.map((note) => [note.id, note]));
      const ref = (id: string) =>
        id === activityTabId
          ? { id, title: "AI activity" }
          : byId.has(id)
          ? { id, title: byId.get(id)!.title, kind: byId.get(id)!.kind }
          : [];
      const active = deps.activeId();
      const open =
        active && active !== activityTabId ? byId.get(active) : undefined;
      return {
        view: deps.settingsOpen()
          ? "settings"
          : active === activityTabId
          ? "activity"
          : open
          ? "note"
          : "all_notes",
        openNote: open ? brief(open) : null,
        allNotesFilter: app.filter(),
        noteCount: all.length,
        activeSpace: {
          id: space.id,
          name: space.name,
          icon: space.icon,
          appearance: space.appearance ?? "auto",
          pinned: space.pinned.flatMap(ref),
          tabs: spaceTabIds(space).flatMap(ref),
          previewTab: space.preview,
          savedQueries: space.queries,
        },
        spaces: state.spaces.map((item) => ({
          id: item.id,
          name: item.name,
          icon: item.icon,
          active: item.id === state.activeId,
          openTabs: spaceTabIds(item).length + item.pinned.length,
        })),
        essentials: state.essentials.flatMap(ref),
        properties: definitions().map((def) => describeProperty(def, all)),
        settings: {
          appearance: app.appearance(),
          canvasTheme: app.canvasAppearance(),
          sidebarMode: app.sidebarMode(),
          sidebarCollapsed: app.sidebarCollapsed(),
          collapsedStyle: app.collapsedStyle(),
          tabLayout: app.tabLayout(),
          autoIndex: app.autoIndex(),
          autoTag: app.autoTag(),
        },
        validValues: {
          icons: app.tagIconNames,
          colors: `<hue>-<shade>; hues: ${tagHues.join(
            ", ",
          )}; shades: ${tagShades.join(", ")}`,
          spaceIcons,
        },
      };
    },

    list_notes: ({ filter, kind, limit = 50, offset = 0 }) => {
      const query = filter?.trim() ? parseTagQuery(filter) : null;
      if (query?.error) throw new Error(query.error);
      const matches = notes()
        .filter(
          (note) =>
            (!kind || note.kind === kind) &&
            (!query?.match ||
              query.match(new Set(readTags(note).map(normalizeTag)), note)),
        )
        .sort((a, b) => b.updated - a.updated);
      return {
        total: matches.length,
        notes: matches.slice(offset, offset + limit).map(brief),
        nextOffset: matches.length > offset + limit ? offset + limit : null,
      };
    },

    search_notes: ({ query }) =>
      searchNotes(notes(), query)
        .slice(0, 20)
        .map(({ note }) => ({
          ...brief(note),
          preview: preview(note).slice(0, 320),
          isOpenNote: note.id === deps.activeId(),
        })),

    read_note: ({ noteId, offset = 0 }) => {
      const item = noteOf(noteId);
      const instance = deps.activeId() === item.id ? deps.api() : null;
      const elements = (instance?.getSceneElements() ?? item.elements).filter(
        (element) => !element.isDeleted,
      );
      return {
        id: item.id,
        title: item.title,
        kind: item.kind,
        properties: readableProperties(item, definitions()),
        description: noteDescription(item),
        isOpenNote: item.id === deps.activeId(),
        markdown:
          item.kind === "markdown"
            ? item.markdown.slice(offset, offset + 16000)
            : undefined,
        source:
          item.kind === "interactive"
            ? (item.interactive?.source ?? "").slice(offset, offset + 16000)
            : undefined,
        permissions:
          item.kind === "interactive"
            ? item.interactive?.meta.permissions ?? []
            : undefined,
        assets:
          item.kind === "interactive"
            ? item.interactive?.assets ?? []
            : undefined,
        selected: instance?.getAppState().selectedElementIds,
        elements:
          item.kind === "canvas"
            ? elements.slice(offset, offset + 100).map((e) => ({
                id: e.id,
                type: e.type,
                subtype: e.subtype,
                text: elementText(e).slice(0, 2500),
                strokeColor: e.strokeColor,
                backgroundColor: e.backgroundColor,
                locked: e.locked || undefined,
                customData:
                  e.subtype === "math"
                    ? {
                        useTex: e.customData?.useTex,
                        mathMode:
                          e.customData?.mathMode ??
                          (e.customData?.mathOnly === undefined
                            ? undefined
                            : e.customData.mathOnly
                            ? "math"
                            : "mixed"),
                      }
                    : undefined,
                x: e.x,
                y: e.y,
                width: e.width,
                height: e.height,
              }))
            : undefined,
        nextOffset:
          item.kind === "markdown"
            ? item.markdown.length > offset + 16000
              ? offset + 16000
              : null
            : item.kind === "interactive"
            ? (item.interactive?.source.length ?? 0) > offset + 16000
              ? offset + 16000
              : null
            : elements.length > offset + 100
            ? offset + 100
            : null,
      };
    },

    open_note: ({ noteId, elementId, keep }) => {
      const note = noteOf(noteId);
      app.open(note.id, elementId, keep);
      return { opened: note.title };
    },

    open_view: ({ view, filter, section }) => {
      if (view === "all_notes") {
        app.open(null);
        if (filter !== undefined) app.setFilter(filter);
      } else if (view === "activity") app.showActivity();
      else {
        const ids = settingsSections().map((item) => item.id);
        if (section && !ids.includes(section))
          throw new Error(
            `No settings section “${section}” (its extension may be off). Sections: ${ids.join(
              ", ",
            )}.`,
          );
        app.openSettings(section);
      }
      return { view };
    },

    create_note: ({ kind, title, properties, markdown, open = true }) => {
      if (markdown && kind !== "markdown")
        throw new Error("Only Markdown notes take markdown content.");
      const created: Note = withValues(
        {
          ...newNote(
            kind,
            cleanTitle(title ?? "") ||
              (kind === "canvas" ? "Untitled canvas" : "Untitled note"),
          ),
          ...(markdown && { markdown }),
        },
        properties,
      );
      app.commit([created, ...notes()]);
      deps.touchNote?.(created.id);
      if (open) app.open(created.id, undefined, true);
      return { id: created.id, title: created.title, opened: open };
    },

    rename_note: ({ noteId, title }) => {
      const note = noteOf(noteId);
      const clean = cleanTitle(title);
      if (!clean) throw new Error("Enter a title.");
      app.renameNote(note.id, clean);
      return { title: clean };
    },

    set_property: ({ noteId, propertyId, value }) => {
      const note = noteOf(noteId);
      const def = writableProperty(propertyId);
      const stored = storedValue(def, note, value);
      if (!app.setProperty(note.id, def.id, stored))
        throw new Error(
          `Could not set ${def.name}. It takes ${expected(def)}.`,
        );
      const saved = notes().find((item) => item.id === note.id) ?? note;
      return {
        property: def.key,
        value: readableProperties(saved, definitions())[def.key] ?? null,
      };
    },

    update_property: ({ noteIds, propertyId, add = [], remove = [] }) => {
      const def = writableProperty(propertyId);
      if (def.type !== "multi-select" && def.type !== "array")
        throw new Error(`${def.name} holds one value. Use set_property.`);
      if (!add.length && !remove.length)
        throw new Error("Pass values to add or remove.");
      const ids = new Set(
        (noteIds?.length ? noteIds : [undefined]).map((id) => noteOf(id).id),
      );
      const same = (a: Scalar, b: Scalar) =>
        typeof a === "string" && typeof b === "string"
          ? a.toLowerCase() === b.toLowerCase()
          : a === b;
      const removed =
        def.type === "multi-select" && def.id !== "tags"
          ? remove.flatMap((item) => choiceId(def, item, false) ?? [])
          : remove;
      const updated = Date.now();
      let changed = 0;
      const next = notes().map((item) => {
        if (!ids.has(item.id)) return item;
        const current = asList(readProperty(item, def));
        const kept = current.filter(
          (value) => !removed.some((r) => same(r, value)),
        );
        const added =
          def.id === "tags"
            ? cleanTags(item, add).filter(
                (tag) => !kept.some((value) => same(value, tag)),
              )
            : def.type === "multi-select"
            ? add
                .map((value) => choiceId(def, value)!)
                .filter((id) => !kept.includes(id))
            : add;
        const values = [...kept, ...added];
        if (JSON.stringify(values) === JSON.stringify(current)) return item;
        const stored = values.length ? values : undefined;
        if (!validValue(propertyOf(def.id), stored))
          throw new Error(`${def.name} takes ${expected(def)}.`);
        changed++;
        return { ...withProperty(item, def.id, stored), updated };
      });
      if (changed) app.commit(next);
      return { property: def.key, notes: ids.size, changed };
    },

    manage_property: ({
      action,
      propertyId,
      name,
      type,
      itemType,
      icon,
      ...look
    }) => {
      checkLook(undefined, icon);
      const settings = Object.fromEntries(
        Object.entries(look).filter(([, value]) => value !== undefined),
      );
      if (action === "create") {
        if (!name?.trim() || !type) throw new Error("Pass a name and type.");
        const created = app.createProperty(name, type, itemType);
        if (!created)
          throw new Error(
            `Could not create “${name}”. Names must be unique and can't use : & | ! ( ) " # ,`,
          );
        if (icon || Object.keys(settings).length)
          app.saveProperty({
            ...propertyOf(created.id),
            ...(icon && { icon: icon as PropertyDefinition["icon"] }),
            ...settings,
          });
        return { property: describeProperty(propertyOf(created.id), notes()) };
      }
      const def = propertyOf(propertyId);
      if (def.source) throw new Error(`${def.name} is managed automatically.`);
      if (action === "delete") {
        if (def.builtIn)
          throw new Error(`${def.name} is built in and can't be deleted.`);
        app.ask({
          title: `Delete ${def.name}?`,
          label: "",
          value: "",
          detail: `This removes the ${def.name} property and its value from every note. This can't be undone.`,
          confirmLabel: "Delete",
          destructive: true,
          confirm: () => app.deleteProperty(def.id),
        });
        return {
          status: `Asked the user to confirm deleting ${def.name} in a dialog. It is not deleted yet.`,
        };
      }
      if (def.builtIn && (name || type || itemType))
        throw new Error(
          `${def.name} is built in. Only its icon and card settings can change.`,
        );
      const next: PropertyDefinition = {
        ...def,
        ...(name?.trim() && { name: name.trim() }),
        ...(type && { type }),
        ...(itemType && { itemType }),
        ...(type &&
          type !== def.type &&
          (type === "select" || type === "multi-select") &&
          !def.options && { options: [] }),
        ...(icon && { icon: icon as PropertyDefinition["icon"] }),
        ...settings,
      };
      if (!app.saveProperty(next))
        throw new Error(
          `Could not update ${def.name}. Names must be unique, and a type change must keep every value.`,
        );
      return { property: describeProperty(propertyOf(def.id), notes()) };
    },

    manage_property_option: ({
      propertyId,
      option,
      action,
      newName,
      color,
      icon,
      folder,
      hiddenOnCards,
    }) => {
      checkLook(color, icon);
      const def = writableProperty(propertyId);
      if (def.id === "tags") {
        const category = categoryOf(option);
        if (action === "delete") {
          if (!category) throw new Error(`No tag named “${option}”.`);
          app.deleteTag(category.tag);
          return {
            status: `Asked the user to confirm deleting “${category.tag}” in a dialog.`,
          };
        }
        const look: TagAppearance = {
          ...(color && { color: color as TagColor }),
          ...(icon && { icon: icon as Category["icon"] }),
          ...(folder !== undefined && { folder }),
        };
        if (category?.automatic)
          throw new Error(
            `“${category.tag}” is automatic and can't be changed.`,
          );
        if (category) {
          if (Object.keys(look).length)
            app.setTagAppearance(category.tag, look);
        } else app.addTag(option, look);
        let tag = category?.tag ?? parseTags(option)[0] ?? option;
        if (hiddenOnCards !== undefined) setHiddenOnCards(tag, hiddenOnCards);
        if (newName) tag = app.renameTagTo(tag, newName);
        return { property: "tags", option: tag, added: !category };
      }
      if (!isChoice(def))
        throw new Error(
          `${def.name} has no options. Only Tags, select and multi-select do.`,
        );
      if (folder !== undefined || hiddenOnCards !== undefined)
        throw new Error("folder and hiddenOnCards apply only to tags.");
      const found =
        def.options?.find((item) => item.id === option) ??
        findOptionByName(def, option);
      if (action === "delete") {
        if (!found) throw new Error(`${def.name} has no option “${option}”.`);
        app.ask({
          title: `Delete “${found.name}”?`,
          label: "",
          value: "",
          detail: `This removes “${found.name}” from ${def.name} on every note.`,
          confirmLabel: "Delete",
          destructive: true,
          confirm: () => deleteOption(def.id, found.id),
        });
        return {
          status: `Asked the user to confirm deleting “${found.name}” in a dialog.`,
        };
      }
      const target = found ?? app.addPropertyOption(def.id, option);
      if (!target) throw new Error(`Could not add “${option}” to ${def.name}.`);
      const current = propertyOf(def.id);
      if (newName || color || icon) {
        const options = (current.options ?? []).map((item) =>
          item.id === target.id
            ? {
                ...item,
                ...(newName?.trim() && { name: newName.trim() }),
                ...(color && { color: color as TagColor }),
                ...(icon && { icon: icon as Category["icon"] }),
              }
            : item,
        );
        if (!app.saveProperty({ ...current, options }))
          throw new Error(
            `Could not update “${target.name}”. Option names must be unique.`,
          );
      }
      const saved =
        propertyOf(def.id).options?.find((item) => item.id === target.id) ??
        target;
      return {
        property: def.key,
        option: { id: saved.id, name: saved.name },
        added: !found,
      };
    },

    delete_note: ({ noteId }) => {
      const note = noteOf(noteId);
      app.deleteNote(note.id);
      return {
        status: `Asked the user to confirm deleting “${note.title}” in a dialog. It is not deleted yet.`,
      };
    },

    append_markdown: ({ noteId, text }) => {
      const note = markdownNote(noteId);
      setMarkdown(note.id, (value) =>
        [value, text].filter(Boolean).join("\n\n"),
      );
      return { changed: true };
    },

    edit_markdown: ({ noteId, find, replace, all }) => {
      const note = markdownNote(noteId);
      const count = note.markdown.split(find).length - 1;
      if (!count)
        throw new Error(
          "That text is not in the note. Read it again and copy the passage exactly.",
        );
      if (count > 1 && !all)
        throw new Error(
          `That text occurs ${count} times. Include more context, or set all to true.`,
        );
      setMarkdown(note.id, (value) => value.split(find).join(replace));
      return { replaced: all ? count : 1 };
    },

    set_markdown: ({ noteId, markdown }) => {
      const note = markdownNote(noteId);
      setMarkdown(note.id, () => markdown);
      return { changed: true };
    },

    add_elements: async ({ noteId, elements }) =>
      canvasTools.addElements(await canvas(noteId), elements),

    edit_text: async ({ noteId, id, text }) =>
      canvasTools.editText(await canvas(noteId), id, text),

    update_elements: async ({ noteId, elements }) =>
      canvasTools.updateElements(await canvas(noteId), elements),

    delete_elements: async ({ noteId, ids }) =>
      canvasTools.deleteElements(await canvas(noteId), ids),

    edit_canvas: async (args) => {
      if (!args.add?.length && !args.update?.length && !args.delete?.length)
        throw new Error("Pass elements to add, update, or delete.");
      return canvasTools.editCanvas(await canvas(args.noteId), args);
    },

    arrange_elements: async (args) =>
      canvasTools.arrange(await canvas(args.noteId), args),

    create_diagram: async (args) =>
      canvasTools.diagram(await canvas(args.noteId), args),

    create_mermaid_diagram: async ({ noteId, mermaid, x, y }) =>
      canvasTools.mermaid(await canvas(noteId), mermaid, { x, y }),

    create_table: async (args) =>
      canvasTools.table(await canvas(args.noteId), args),

    create_chart: async (args) => {
      for (const entry of args.series)
        if (args.type !== "pie" && entry.values.length !== args.labels.length)
          throw new Error("Each series needs one value per label.");
      return canvasTools.chart(await canvas(args.noteId), args);
    },

    take_screenshot: async ({ noteId, ids, maxSize }) => {
      const note = noteOf(noteId);
      if (note.kind === "interactive") {
        if (deps.activeId() !== note.id) app.open(note.id, undefined, true);
        const started = Date.now();
        let root: HTMLElement | null = null;
        while (Date.now() - started < 3000) {
          root = document.querySelector<HTMLElement>(
            `[data-interactive-root="${CSS.escape(note.id)}"]`,
          );
          const diag = readDiagnostics(note.id);
          if (
            root &&
            root.offsetWidth > 0 &&
            root.offsetHeight > 0 &&
            (diag.mountedAt || diag.compileError || diag.runtimeError)
          ) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        if (!root || root.offsetWidth <= 0 || root.offsetHeight <= 0) {
          throw new Error("The interactive note is not visible on screen.");
        }
        const rect = root.getBoundingClientRect();
        const data = await itonox.interactive.capture({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
        const diag = readDiagnostics(note.id);
        return {
          __image: { data, mimeType: "image/png" },
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          ...(diag.compileError && { compileError: diag.compileError }),
          ...(diag.runtimeError && { runtimeError: diag.runtimeError }),
        };
      }
      return canvasTools.screenshot(await canvas(note.id), ids, maxSize);
    },

    describe_canvas: async ({ noteId, offset }) =>
      canvasTools.describe(await canvas(noteId), offset),

    search_canvas: async ({ noteId, query, types }) =>
      canvasTools.search(await canvas(noteId), query, types),

    check_layout: async ({ noteId, ids }) =>
      canvasTools.checkLayout(await canvas(noteId), ids),

    canvas_snapshot: async (args) => {
      const note = noteOf(args.noteId);
      return canvasTools.snapshot(await canvas(note.id), note.id, args);
    },

    focus_canvas: async ({ noteId, ids }) => {
      const instance = await canvas(noteId);
      if (!ids?.length) {
        instance.scrollToContent(undefined, {
          fitToViewport: true,
          animate: true,
        });
        return { focused: "all content" };
      }
      const wanted = new Set(ids);
      const targets = instance
        .getSceneElements()
        .filter((element) => wanted.has(element.id));
      if (!targets.length)
        throw new Error("None of those elements are on the canvas.");
      instance.scrollToContent(targets, { fitToViewport: true, animate: true });
      instance.updateScene({
        appState: {
          selectedElementIds: Object.fromEntries(
            targets.map((element) => [element.id, true as const]),
          ),
        },
      });
      return { focused: targets.length };
    },

    manage_tab: ({ action, noteId }) => {
      if (action === "reopen_closed") return app.reopenTab();
      if (action === "go_back") return app.goBack();
      if (action === "go_forward") return app.goForward();
      const note = noteOf(noteId);
      const state = deps.spaces();
      const space = activeSpaceOf(state);
      const pinned = space.pinned.includes(note.id);
      const essential = state.essentials.includes(note.id);
      if (action === "keep") {
        if (space.preview === note.id) app.keepTab(note.id);
        else if (!space.tabs.includes(note.id) && !pinned && !essential)
          app.open(note.id, undefined, true);
      } else if (action === "close") app.closeTab(note.id);
      else if (action === "pin" || action === "unpin") {
        if (pinned !== (action === "pin")) app.togglePin(note.id);
      } else if (essential !== (action === "add_to_essentials"))
        app.toggleEssential(note.id);
      return { done: action };
    },

    switch_space: ({ spaceId }) => {
      const space = spaceOf(spaceId);
      app.switchSpace(space.id);
      return { space: space.name };
    },

    create_space: ({ name, icon }) => {
      app.addSpace({ name, icon: spaceIcon(icon) });
      const created = activeSpaceOf(deps.spaces());
      return { id: created.id, name: created.name, icon: created.icon };
    },

    edit_space: ({ spaceId, name, icon, appearance }) => {
      const space = spaceId ? spaceOf(spaceId) : activeSpaceOf(deps.spaces());
      app.editSpace(space.id, {
        ...(name && { name: name.trim() }),
        ...(icon && { icon: spaceIcon(icon) }),
        ...(appearance && { appearance }),
      });
      return { id: space.id };
    },

    delete_space: ({ spaceId }) => {
      const space = spaceOf(spaceId);
      if (deps.spaces().spaces.length <= 1)
        throw new Error("The last space can't be deleted.");
      app.deleteSpace(space.id);
      return {
        status: `Asked the user to confirm deleting the space “${space.name}” in a dialog.`,
      };
    },

    move_note_to_space: ({ noteId, spaceId, follow }) => {
      const note = noteOf(noteId);
      const target = spaceOf(spaceId);
      const state = deps.spaces();
      const holds = (space: typeof state.spaces[number]) =>
        space.pinned.includes(note.id) || spaceTabIds(space).includes(note.id);
      const from =
        [activeSpaceOf(state), ...state.spaces].find(holds) ??
        activeSpaceOf(state);
      if (from.id !== target.id)
        app.moveTabBetweenSpaces(note.id, from.id, target.id);
      if (follow) app.switchSpace(target.id);
      return { from: from.name, to: target.name };
    },

    manage_saved_query: ({ action, expression, name, tree }) => {
      const queries = activeSpaceOf(deps.spaces()).queries;
      const existing = queries.find((item) => item.expression === expression);
      if (action === "add") {
        if (existing)
          throw new Error("A folder with that expression already exists.");
        app.setSavedQueries((items) => [
          ...items,
          {
            expression,
            name: name?.trim() || expression,
            ...(tree && { tree }),
          },
        ]);
        return { added: name?.trim() || expression };
      }
      if (!existing)
        throw new Error(
          `No folder has that expression. Folders: ${
            queries.map((item) => item.expression).join(", ") || "none"
          }.`,
        );
      if (action === "remove")
        app.setSavedQueries((items) =>
          items.filter((item) => item !== existing),
        );
      else
        app.setSavedQueries((items) =>
          items.map((item) =>
            item === existing
              ? {
                  ...item,
                  ...(name?.trim() && { name: name.trim() }),
                  ...(tree !== undefined && { tree }),
                }
              : item,
          ),
        );
      return { done: action };
    },

    set_preferences: (args) => {
      // Read before writing: Solid batches signal writes until the next flush.
      const appearance = app.appearance();
      const flipped = app.canvasAppearance() !== appearance;
      if (args.appearance) app.setAppearance(args.appearance);
      if (args.canvasTheme) {
        const wantFlipped =
          args.canvasTheme !== (args.appearance ?? appearance);
        if (wantFlipped !== flipped) app.toggleCanvasTheme();
      }
      if (args.sidebarMode) app.setSidebarMode(args.sidebarMode);
      if (args.sidebarCollapsed !== undefined)
        app.setSidebarCollapsed(args.sidebarCollapsed);
      if (args.collapsedStyle) app.setCollapsedStyle(args.collapsedStyle);
      if (args.tabLayout) app.setTabLayout(args.tabLayout);
      if (args.autoIndex !== undefined) app.setAutoIndex(args.autoIndex);
      if (args.autoTag !== undefined) app.setAutoTag(args.autoTag);
      if (args.markdownPreview !== undefined)
        app.setMarkdownPreview(args.markdownPreview);
      return { changed: Object.keys(args) };
    },

    export_note: async ({ noteId, format }) => {
      const note = noteOf(noteId);
      if (format !== "file" && note.kind !== "canvas")
        throw new Error(
          "Only canvases export as SVG, PDF, or to an export target.",
        );
      if (note.kind === "canvas") await deps.waitForCanvas(note.id);
      else if (deps.activeId() !== note.id) app.open(note.id, undefined, true);
      const target = exportTargets().find((item) => item.id === format);
      if (target) {
        target.run();
        return {
          status: `Opened the ${target.label} export dialog for the user.`,
        };
      }
      if (format !== "svg" && format !== "file") {
        const formats = [
          "file",
          "svg",
          ...exportTargets().map((item) => item.id),
        ];
        throw new Error(
          `Export to ${format} isn't available (its extension may be turned off). Formats: ${formats.join(
            ", ",
          )}.`,
        );
      }
      await app.exportNote(format === "svg");
      return { status: "Saved the file to the user's downloads." };
    },

    index_notes: ({ noteId }) => {
      if (noteId) noteOf(noteId);
      if (app.indexing()) return { status: "Indexing is already running." };
      void app.buildIndex(noteId);
      return { status: "Started indexing in the background." };
    },

    sync_git: () => {
      const git = syncProviders().find((provider) => provider.id === "git");
      if (!git)
        throw new Error("Git sync is turned off in Settings › Extensions.");
      deps.afterTurn(() => void git.sync());
      return { status: "Git sync will start when this reply finishes." };
    },

    list_commands: () =>
      app.commands().map((command) => ({
        label: command.label,
        group: command.group,
        options: command.options?.map((option) => option.label),
      })),

    run_command: ({ label, option }) => {
      const commands = app.commands();
      const find = <T extends { label: string }>(list: T[], wanted: string) =>
        list.find((item) => item.label === wanted) ??
        list.find((item) => item.label.toLowerCase() === wanted.toLowerCase());
      const command = find(commands, label);
      if (!command)
        throw new Error(
          "No command has that label right now. Call list_commands.",
        );
      if (command.id === "git-sync") return handlers.sync_git({});
      if (command.options) {
        if (!option)
          throw new Error(
            `Choose an option: ${command.options
              .map((item) => item.label)
              .join("; ")}.`,
          );
        const choice = find(command.options, option);
        if (!choice)
          throw new Error("That option is not available for this command.");
        choice.run();
        return { ran: `${command.label} › ${choice.label}` };
      }
      command.run();
      return { ran: command.label };
    },

    interactive_docs: ({ topic, query }) => itonox.interactive.docs(topic, query),

    create_interactive_note: async ({
      title,
      source,
      properties,
      permissions,
      description,
      open = true,
    }) => {
      const created = newNote(
        "interactive",
        cleanTitle(title) || "Untitled interactive note",
      );
      const compiled = await compileSource(created.id, source);
      if ("error" in compiled) {
        return {
          created: false,
          error: compiled.error,
          line: compiled.line,
          column: compiled.column,
        };
      }
      created.interactive = {
        source,
        meta: {
          ...(permissions?.length && { permissions }),
          ...(description?.trim() && { description: description.trim() }),
        },
      };
      const withProps = withValues(created, properties);
      trustSource(created.id, source, created.interactive.meta.permissions);
      app.commit([withProps, ...notes()]);
      deps.touchNote?.(created.id);
      if (open) app.open(created.id, undefined, true);
      return { id: created.id, title: created.title, opened: open };
    },

    edit_interactive_note: async ({
      noteId,
      find,
      replace,
      all,
      source,
      permissions,
      description,
    }) => {
      const note = interactiveNote(noteId);
      const current = note.interactive!.source;
      let nextSource = current;
      if (source !== undefined) {
        nextSource = source;
      } else if (find !== undefined) {
        if (replace === undefined)
          throw new Error("Pass replace when using find.");
        const parts = current.split(find);
        if (parts.length === 1)
          throw new Error("The text in find was not found in index.jsx.");
        if (parts.length > 2 && !all)
          throw new Error(
            "The text in find matched more than once. Include more context or pass all: true.",
          );
        nextSource = all ? parts.join(replace) : current.replace(find, replace);
      }
      if (nextSource !== current) {
        const compiled = await compileSource(note.id, nextSource);
        if ("error" in compiled) {
          return {
            updated: false,
            error: compiled.error,
            line: compiled.line,
            column: compiled.column,
          };
        }
      }
      const nextPermissions =
        permissions !== undefined
          ? permissions.length
            ? permissions
            : undefined
          : note.interactive!.meta.permissions;
      if (nextSource !== current || permissions !== undefined) {
        trustSource(note.id, nextSource, nextPermissions);
      }
      app.update(note.id, (item) => {
        const prev = item.interactive!;
        const meta = { ...prev.meta };
        if (permissions !== undefined) {
          if (permissions.length) meta.permissions = permissions;
          else delete meta.permissions;
        }
        if (description !== undefined) {
          const trimmed = description.trim();
          if (trimmed) meta.description = trimmed;
          else delete meta.description;
        }
        return {
          ...item,
          updated: Date.now(),
          interactive: { ...prev, source: nextSource, meta },
        };
      });
      return { updated: true, id: note.id, title: note.title };
    },

    read_interactive_note: ({ noteId }) => {
      const note = interactiveNote(noteId);
      const diag = readDiagnostics(note.id);
      return {
        id: note.id,
        title: note.title,
        tags: readTags(note),
        source: note.interactive!.source,
        meta: note.interactive!.meta,
        assets: note.interactive!.assets ?? [],
        state: note.interactive!.state ?? {},
        diagnostics: diag,
      };
    },

    write_interactive_asset: async ({
      noteId,
      name,
      content,
      encoding = "utf8",
    }) => {
      const note = interactiveNote(noteId);
      let data: Uint8Array;
      if (encoding === "base64") {
        const binary = atob(content);
        data = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
      } else {
        data = new TextEncoder().encode(content);
      }
      const assets = await itonox.interactive.writeAsset(note.id, name, data);
      app.update(note.id, (item) =>
        item.interactive
          ? {
              ...item,
              updated: Date.now(),
              interactive: { ...item.interactive, assets },
            }
          : item,
      );
      return { written: name, assets };
    },

    remove_interactive_asset: async ({ noteId, name }) => {
      const note = interactiveNote(noteId);
      const assets = await itonox.interactive.removeAsset(note.id, name);
      app.update(note.id, (item) =>
        item.interactive
          ? {
              ...item,
              updated: Date.now(),
              interactive: { ...item.interactive, assets },
            }
          : item,
      );
      return { removed: name, assets };
    },

    embed_interactive_note: async ({
      interactiveNoteId,
      canvasNoteId,
      x,
      y,
      width,
      height,
    }) => {
      const interactive = interactiveNote(interactiveNoteId);
      const targetCanvas = noteOf(canvasNoteId);
      if (targetCanvas.kind !== "canvas")
        throw new Error("The target note is not a canvas.");
      const api = await deps.waitForCanvas(targetCanvas.id);
      const element = insertInteractiveEmbed(api, interactive.id, {
        x,
        y,
        width,
        height,
      });
      return {
        elementId: element.id,
        canvasNoteId: targetCanvas.id,
        interactiveNoteId: interactive.id,
        title: interactive.title,
      };
    },
  };

  return (call: ToolCall): unknown =>
    (handlers[call.name] as (args: unknown) => unknown)(call.args);
}
