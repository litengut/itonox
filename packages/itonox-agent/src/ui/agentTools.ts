import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ToolArgs } from "./schemas";
import { coreToolDefs, isCoreToolName, type CoreToolName } from "./schemas";
import { itonox } from "@itonox/core/bridge";
import { visibleInPalette } from "@itonox/core/commands";
import {
  agentTools,
  points,
  type AgentTool,
  type AgentToolContext,
  type ExtensionApp,
} from "@itonox/core/extensions";
import { settingsSections } from "@itonox/core/settingsSections";
import { readDiagnostics } from "@itonox/interactive/renderer/runtime";
import {
  activityTabId,
  claudeTabId,
  isPageTab,
  cleanTitle,
  elementText,
  newNote,
  noteDescription,
  parseTags,
  preview,
  type Note,
} from "@itonox/notes";
import { searchNotes } from "@itonox/properties/noteSearch";
import {
  tagHues,
  tagShades,
  type TagAppearance,
  type TagColor,
  type TagIcon,
} from "@itonox/properties/sidebarModel";
import { setTagLook } from "@itonox/properties/tagOptions";
import { normalizeTag, parseTagQuery } from "@itonox/properties/tagQuery";
import {
  asList,
  findOptionByName,
  isEmptyValue,
} from "@itonox/properties/edit";
import {
  isChoice,
  isReadOnlyProperty,
  readProperty,
  readTags,
  validValue,
  withProperty,
} from "@itonox/properties/model";
import type {
  PropertyDefinition,
  PropertyValue,
  Scalar,
} from "@itonox/properties/types";
import {
  activeSpace as activeSpaceOf,
  spaceIcons,
  spaceTabIds,
  type SpaceIcon,
  type SpacesState,
} from "@itonox/core/spaces";
import { createCanvasTools } from "./canvasTools";
import type { AppStore } from "@itonox/core/register";

export type ToolDeps = {
  app: AppStore;
  /** The narrow app API handed to extension tools. */
  extensionApp: ExtensionApp;
  /** Untracked, always-current reads (Solid batches signal writes). */
  activeId: () => string | null;
  spaces: () => SpacesState;
  api: () => ExcalidrawImperativeAPI | null;
  settingsOpen: () => boolean;
  hiddenTags: () => string[];
  /** Opens the canvas if needed and resolves with its live API. */
  waitForCanvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Runs a task once Claude's turn ends. */
  afterTurn: (task: () => void) => void;
  /** Records a note a tool read or changed on the running chat. */
  touchNote?: (noteId: string) => void;
};

type Handlers = {
  [T in CoreToolName]: (args: ToolArgs[T]) => unknown;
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
 * The app's own agent tools and the context every agent tool runs with. Tools
 * act on the live app, the same way the user's clicks do, so the agent can do
 * anything the user can. Register them with `registerAgentTools`; extensions
 * register their own tools beside them.
 */
export function createAgentTools(deps: ToolDeps) {
  const { app } = deps;
  const notes = () => app.latestNotes();
  const canvasTools = createCanvasTools();

  /** The note a tool targets: the given ID, else the open note. */
  function noteOf(id?: string) {
    const target = id ?? deps.activeId();
    if (!target || isPageTab(target))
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
  function cleanTags(values: readonly Scalar[]) {
    return parseTags(values.map(String).join(","));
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
    value: PropertyValue | null | undefined,
  ): PropertyValue | undefined {
    if (value === null || value === undefined) return undefined;
    let next: PropertyValue;
    if (def.id === "tags") next = cleanTags(asList(value));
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
      const stored = storedValue(def, value);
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
    const options =
      def.id === "tags"
        ? app.tagOptions().map((tag) => ({
              name: tag.name,
              color: tag.color,
              icon: tag.icon,
              notes: all.filter((note) => hasTagOrChild(note, tag.name))
                .length,
              hiddenOnCards: hidden.has(normalizeTag(tag.name)) || undefined,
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

  function tagOf(tag: string) {
    const key = normalizeTag(tag);
    return app.tagOptions().find((item) => normalizeTag(item.name) === key);
  }

  function manageOption({
    propertyId,
    option,
    action,
    newName,
    color,
    icon,
    hiddenOnCards,
  }: {
    propertyId: string;
    option: string;
    action: "set" | "delete";
    newName?: string;
    color?: string;
    icon?: string;
    hiddenOnCards?: boolean;
  }) {
    checkLook(color, icon);
    const def = writableProperty(propertyId);
    if (def.id === "tags") {
      const existing = tagOf(option);
      if (action === "delete") {
        if (!existing) throw new Error(`No tag named “${option}”.`);
        app.deleteTag(existing.name);
        return {
          status: `Asked the user to confirm deleting “${existing.name}” in a dialog.`,
        };
      }
      const look: TagAppearance = {
        ...(color && { color: color as TagColor }),
        ...(icon && { icon: icon as TagIcon }),
      };
      if (existing) {
        if (Object.keys(look).length) setTagLook(app, existing.name, look);
      } else app.addTag(option, look);
      let tag = existing?.name ?? parseTags(option)[0] ?? option;
      if (hiddenOnCards !== undefined) setHiddenOnCards(tag, hiddenOnCards);
      if (newName) tag = app.renameTagTo(tag, newName);
      return { property: "tags", option: tag, added: !existing };
    }
    if (!isChoice(def))
      throw new Error(
        `${def.name} has no options. Only Tags, select and multi-select do.`,
      );
    if (hiddenOnCards !== undefined)
      throw new Error("hiddenOnCards applies only to tags.");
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
              ...(icon && { icon: icon as TagIcon }),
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
  }

  const listedCommands = () =>
    app.commands
      .all()
      .filter(
        (command) =>
          visibleInPalette(command, app.commands.holds) &&
          (!command.choices || command.choices().length > 0),
      );

  const handlers: Handlers = {
    get_app_state: () => {
      const state = deps.spaces();
      const space = activeSpaceOf(state);
      const all = notes();
      const byId = new Map(all.map((note) => [note.id, note]));
      const ref = (id: string) =>
        id === activityTabId
          ? { id, title: "AI activity" }
          : id === claudeTabId
          ? { id, title: "Claude" }
          : byId.has(id)
          ? { id, title: byId.get(id)!.title, kind: byId.get(id)!.kind }
          : [];
      const active = deps.activeId();
      const open =
        active && !isPageTab(active) ? byId.get(active) : undefined;
      return {
        view: deps.settingsOpen()
          ? "settings"
          : active === activityTabId
          ? "activity"
          : active === claudeTabId
          ? "chat"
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

    find_notes: ({ query, filter, kind, limit, offset = 0 }) => {
      const parsed = filter?.trim() ? parseTagQuery(filter) : null;
      if (parsed?.error) throw new Error(parsed.error);
      const candidates = notes().filter(
        (note) =>
          (!kind || note.kind === kind) &&
          (!parsed?.match ||
            parsed.match(new Set(readTags(note).map(normalizeTag)), note)),
      );
      const text = query?.trim();
      const found = text
        ? searchNotes(candidates, text).map(({ note }) => note)
        : candidates.sort((a, b) => b.updated - a.updated);
      const size = limit ?? (text ? 20 : 50);
      // Format only the requested page: summaries read every property.
      const page = found.slice(offset, offset + size).map((note) =>
        text
          ? {
              ...brief(note),
              preview: preview(note).slice(0, 320),
              isOpenNote: note.id === deps.activeId() || undefined,
            }
          : brief(note),
      );
      return {
        total: found.length,
        notes: page,
        nextOffset: found.length > offset + size ? offset + size : null,
      };
    },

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

    set_property: ({ noteIds, propertyId, value, add = [], remove = [] }) => {
      const def = writableProperty(propertyId);
      const ids = [
        ...new Set((noteIds?.length ? noteIds : [undefined]).map((id) => noteOf(id).id)),
      ];
      if (value !== undefined) {
        if (add.length || remove.length)
          throw new Error("Pass value, or add/remove, not both.");
        for (const id of ids) {
          const stored = storedValue(def, value);
          if (!app.setProperty(id, def.id, stored))
            throw new Error(
              `Could not set ${def.name}. It takes ${expected(def)}.`,
            );
        }
        const saved = notes().find((item) => item.id === ids[0]);
        return {
          property: def.key,
          notes: ids.length,
          value:
            ids.length === 1 && saved
              ? readableProperties(saved, definitions())[def.key] ?? null
              : undefined,
        };
      }
      if (def.type !== "multi-select" && def.type !== "array")
        throw new Error(`${def.name} holds one value. Pass value.`);
      if (!add.length && !remove.length)
        throw new Error("Pass value, or values to add or remove.");
      const wanted = new Set(ids);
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
        if (!wanted.has(item.id)) return item;
        const current = asList(readProperty(item, def));
        const kept = current.filter(
          (current) => !removed.some((r) => same(r, current)),
        );
        const added =
          def.id === "tags"
            ? cleanTags(add).filter(
                (tag) => !kept.some((existing) => same(existing, tag)),
              )
            : def.type === "multi-select"
            ? add
                .map((entry) => choiceId(def, entry)!)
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
      return { property: def.key, notes: ids.length, changed };
    },

    manage_property: ({
      target = "property",
      action,
      propertyId,
      name,
      type,
      itemType,
      icon,
      option,
      newName,
      color,
      hiddenOnCards,
      ...look
    }) => {
      if (target === "option") {
        if (!propertyId || !option)
          throw new Error("Pass propertyId and option.");
        if (action !== "set" && action !== "delete")
          throw new Error("An option takes action set or delete.");
        return manageOption({
          propertyId,
          option,
          action,
          newName,
          color,
          icon,
          hiddenOnCards,
        });
      }
      if (action === "set")
        throw new Error("A property takes action create, update or delete.");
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
      const target = points.exporters.items().find((item) => item.id === format);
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
          ...points.exporters.items().map((item) => item.id),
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

    list_commands: () =>
      listedCommands().map((command) => ({
        label: command.title,
        group: command.category ?? "Workspace",
        options: command.choices?.().map((option) => option.title),
      })),

    run_command: async ({ label, option }) => {
      const find = <T,>(list: readonly T[], title: (item: T) => string, wanted: string) =>
        list.find((item) => title(item) === wanted) ??
        list.find((item) => title(item).toLowerCase() === wanted.toLowerCase());
      const command = find(listedCommands(), (item) => item.title, label);
      if (!command)
        throw new Error(
          "No command has that label right now. Call list_commands.",
        );
      const replacement = agentTools().find(
        (tool) => tool.commandId === command.id,
      );
      if (replacement) return replacement.run({}, context);
      if (command.choices) {
        const choices = command.choices();
        if (!option)
          throw new Error(
            `Choose an option: ${choices.map((item) => item.title).join("; ")}.`,
          );
        const choice = find(choices, (item) => item.title, option);
        if (!choice)
          throw new Error("That option is not available for this command.");
        await app.commands.execute(command.id, choice.args);
        return { ran: `${command.title} › ${choice.title}` };
      }
      await app.commands.execute(command.id);
      return { ran: command.title };
    },
  };

  const context: AgentToolContext = {
    app: deps.extensionApp,
    afterTurn: deps.afterTurn,
    note: noteOf,
    touch: (id) => deps.touchNote?.(id),
    canvas: (id) => deps.waitForCanvas(id),
    withProperties: (note, values) =>
      withValues(note, values as Record<string, PropertyValue>),
  };

  /**
   * The one unavoidable cast: `handlers` is correlated by tool name (each takes
   * its own schema's output) and TS cannot express that for a name known only
   * at runtime. The agent runner has already parsed `args` with that tool's schema.
   */
  const callHandler = (name: CoreToolName, args: unknown) =>
    (handlers[name] as (args: unknown) => unknown)(args);
  const tools: AgentTool[] = Object.keys(handlers)
    .filter(isCoreToolName)
    .map((name) => ({ name, ...coreToolDefs[name], run: (args: unknown) => callHandler(name, args) }));
  return { tools, context };
}
