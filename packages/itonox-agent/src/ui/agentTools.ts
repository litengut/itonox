import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { z } from "zod";
import type { ToolArgs } from "./schemas";
import { coreToolDefs, coreToolNames, type CoreToolDef, type CoreToolName } from "./schemas";
import { itonox } from "@itonox/core/bridge";
import type { CommandSpec } from "@itonox/core/commands";
import { points, type CoreServices } from "@itonox/core/extensions";
import type { CanvasService } from "@itonox/canvas/augment";
import type { AgentTurn } from "../augment";
import { settingsSections } from "@itonox/core/settingsSections";
import { readDiagnostics } from "@itonox/interactive/renderer/runtime";
import { activityTabKey, claudeTabKey } from "@itonox/agent/chat";
import { cleanTitle, noteDescription } from "@itonox/agent/aiIndex";
import { elementText } from "@itonox/canvas/data";
import {
  assembleNote,
  isKind,
  newNoteId,
  noteModified,
  notePreview,
  noteTitle,
  type Note,
  type NoteOf,
} from "@itonox/core/notes";
import { parseAITags } from "../aiIndex";
import { parseTags, readTags } from "@itonox/query/tags";
import { searchNotes } from "@itonox/query/noteSearch";
import {
  findTagIcon,
  loadTagColor,
  lookValue,
  readLook,
  tagHues,
  tagShades,
} from "@itonox/property-types/look";
import { type TagAppearance } from "@itonox/properties/tags";
import { setTagLook } from "@itonox/properties/tags";
import { addFolder, findFolder, foldersOf, removeFolder, updateFolder } from "@itonox/query/savedQueries";
import { normalizeTag } from "@itonox/query/tagQuery";
import { parseUnifiedQuery } from "@itonox/query/unifiedQuery";
import { findOptionByName } from "@itonox/property-types/choice";
import { asList, isEmptyValue } from "@itonox/property-types/scalars";
import {
  optionsOf,
  prop,
  withProp,
  type Property,
  type PropertyCatalog,
  type PropertyOption,
  type PropertyType,
  type PropertyValue,
  type Json,
  type Scalar,
} from "@itonox/core/properties";
import {
  activeSpace as activeSpaceOf,
  noteTab,
  parseTabKey,
  spaceTabKeys,
  type SpacesState,
  type TabKey,
} from "@itonox/core/spaces";
import { createCanvasTools } from "./canvasTools";
import type { AppStore } from "@itonox/core/register";

/** What the app hands the agent package: reads and hooks that live in the store. */
export type AgentHost = {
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

export type ToolDeps = AgentHost & {
  app: AppStore;
  /** Core and canvas services provided by the extension host. */
  services: CoreServices & { canvas: CanvasService };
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

const isChoice = (def: Property) => def.type.id === "select" || def.type.id === "multi-select";
const isList = (def: Property) =>
  def.type.id === "list" || def.type.id === "set" || def.type.id === "multi-select";

/** The property with its choice options replaced; other types have none. */
function withOptions(def: Property, options: readonly PropertyOption[]): Property {
  const { type } = def;
  return type.id === "select" || type.id === "multi-select"
    ? { ...def, type: { ...type, options: [...options] } }
    : def;
}

/** The type the agent's `type` and `itemType` name; a change keeps a choice's options. */
function typeFor(
  type: "text" | "number" | "date" | "checkbox" | "url" | "select" | "multi-select" | "array",
  itemType: "text" | "number" | "date" | "checkbox" | "url" | undefined,
  previous?: PropertyType,
): PropertyType {
  switch (type) {
    case "array":
      return { id: "list", item: itemType ?? "text" };
    case "select":
    case "multi-select":
      return { id: type, options: previous ? [...optionsOf(previous)] : [] };
    default:
      return { id: type };
  }
}

/** A note's set property values by key, with option names instead of IDs. */
function readableProperties(
  catalog: PropertyCatalog,
  note: Note,
  entries: ReturnType<PropertyCatalog["visible"]>,
) {
  const values: Record<string, PropertyValue> = {};
  for (const { property: def } of entries) {
    if (def.type.id === "datetime" || def.id === "kind") continue;
    const value = catalog.read(note, def.id);
    if (value === undefined || isEmptyValue(value)) continue;
    const options = optionsOf(def.type);
    const name = (item: Json): Json =>
      typeof item === "object" && item !== null
        ? item
        : (options.find((option) => option.id === item)?.name ?? item);
    values[def.key] = isChoice(def) ? (Array.isArray(value) ? value.map(name) : name(value)) : value;
  }
  return values;
}

function summary(catalog: PropertyCatalog, note: Note) {
  return {
    id: note.id,
    title: noteTitle(note),
    kind: String(note.properties.kind ?? ""),
    properties: readableProperties(catalog, note, catalog.visible()),
    updated: new Date(noteModified(note)).toISOString(),
    description: noteDescription(note),
  };
}

/**
 * The agent's own tools as commands (`agent` set, hidden from the palette),
 * and the turn context agent-run commands receive. Tools act on the live app,
 * the same way the user's clicks do, so the agent can do anything the user can.
 * Contribute the commands through `points.commands`; other extensions
 * contribute theirs beside them.
 */
export function createAgentTools(deps: ToolDeps) {
  const { app, services } = deps;
  const notes = () => services.notes.latest();
  const canvasTools = createCanvasTools();

  /** The note a tool targets: the given ID, else the open note. */
  function noteOf(id?: string) {
    let target: string | undefined;
    if (id !== undefined) {
      const ref = parseTabKey(id);
      if (ref) {
        if (ref.type !== "note") throw new Error("No note is open. Pass a noteId.");
        target = ref.id;
      } else {
        target = id;
      }
    } else {
      const active = deps.activeId();
      const ref = parseTabKey(active);
      if (ref) {
        if (ref.type === "note") target = ref.id;
      } else if (active) {
        target = active;
      }
    }
    if (!target)
      throw new Error("No note is open. Pass a noteId.");
    const note = notes().find((item) => item.id === target);
    if (!note) throw new Error("No note has that ID.");
    deps.touchNote?.(note.id);
    return note;
  }
  function markdownNote(id?: string): NoteOf<"markdown"> {
    const note = noteOf(id);
    if (!isKind(note, "markdown"))
      throw new Error(
        isKind(note, "canvas")
          ? "That note is a canvas. Use the canvas tools."
          : "That note is an interactive note. Use the interactive note tools.",
      );
    return note;
  }
  const setMarkdown = (id: string, change: (text: string) => string) =>
    services.notes.update(
      id,
      (item) => {
        if (!isKind(item, "markdown")) return item;
        // Solid blocks the assistant writes wait for the user's approval.
        const text = change(item.text);
        return { ...item, text };
      },
      "agent",
    );
  const canvas = (id?: string) => deps.waitForCanvas(noteOf(id).id);
  function spaceOf(id: string) {
    const space = deps.spaces().spaces.find((item) => item.id === id);
    if (!space) throw new Error("No space has that ID.");
    return space;
  }
  const definitions = () => services.properties.visible().map((entry) => entry.property);
  const brief = (note: Note) => summary(services.properties, note);
  const validValue = (def: Property, value: PropertyValue | undefined) =>
    value === undefined || services.properties.parse(def.type, value) !== undefined;
  const readValue = (note: Note, def: Property) => services.properties.read(note, def.id);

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
    if (def.access !== "editable") throw new Error(`${def.name} is set automatically.`);
    return def;
  }
  const expected = (def: Property) => {
    if (def.id === "tags") return "an array of tag names";
    switch (def.type.id) {
      case "list":
        return `an array of ${"item" in def.type ? def.type.item : "text"} values`;
      case "set":
        return `an array of distinct ${"item" in def.type ? def.type.item : "text"} values`;
      case "multi-select":
        return "an array of option IDs or names";
      case "select":
        return "one option ID or name";
      case "date":
        return "a YYYY-MM-DD date";
      case "checkbox":
        return "true or false";
      case "number":
        return "a number";
      case "url":
        return "an http(s) link";
      default:
        return "text";
    }
  };
  function cleanTags(values: readonly Scalar[]) {
    return parseAITags(values.map(String));
  }
  /** An option ID for an ID or name; a new name becomes an option. */
  function choiceId(def: Property, item: Json, create = true) {
    if (typeof item !== "string")
      throw new Error(`${def.name} takes ${expected(def)}.`);
    const current = propertyOf(def.id);
    const options = optionsOf(current.type);
    const option =
      options.find((o) => o.id === item) ??
      findOptionByName({ options }, item) ??
      (create ? app.addPropertyOption(def.id, item) : null);
    if (!option && create)
      throw new Error(`Could not add “${item}” to ${def.name}.`);
    return option?.id;
  }
  /** Turns an agent's value into the stored form for `def`. */
  function storedValue(
    def: Property,
    value: PropertyValue | null | undefined,
  ): PropertyValue | undefined {
    if (value === null || value === undefined) return undefined;
    let next: PropertyValue;
    if (def.id === "tags") next = cleanTags(asList(value));
    else if (def.type.id === "select") {
      if (Array.isArray(value))
        throw new Error(`${def.name} takes ${expected(def)}.`);
      next = choiceId(def, value)!;
    } else if (def.type.id === "multi-select")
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
      if (stored !== undefined) next = withProp(next, def.id, stored);
    }
    return next;
  }
  function describeProperty(def: Property, all: readonly Note[]) {
    const hidden = new Set(deps.hiddenTags());
    const counts = new Map<string, number>();
    if (isChoice(def))
      for (const note of all)
        for (const item of asList(readValue(note, def))) {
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
        : isChoice(def)
          ? optionsOf(def.type).map((option) => ({
              id: option.id,
              name: option.name,
              color: readLook(option).color,
              icon: readLook(option).icon,
              notes: counts.get(option.id.toLowerCase()) ?? 0,
            }))
          : undefined;
    return {
      id: def.id,
      key: def.key,
      name: def.name,
      type: def.type.id === "list" ? "array" : def.type.id,
      itemType: (def.type.id === "list" || def.type.id === "set") && "item" in def.type ? def.type.item : undefined,
      builtIn: def.owner !== "user",
      readOnly: def.access !== "editable",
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
      return withProp(
        withProp(note, id, kept.length ? kept : undefined),
        "modified",
        updated,
      );
    });
    if (changed) services.notes.commit(next, "agent");
    const def = propertyOf(id);
    app.saveProperty(
      withOptions(def, optionsOf(def.type).filter((item) => item.id !== optionId)),
    );
  }

  /** The option's `look` after a color and icon change (checked by `checkLook`). */
  function lookChange(option: PropertyOption, color?: string, icon?: string) {
    const current = readLook(option);
    const look = lookValue({
      color: loadTagColor(color) ?? current.color,
      icon: findTagIcon(icon) ?? current.icon,
    });
    return { look };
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
      const tagColor = loadTagColor(color);
      const tagIcon = findTagIcon(icon);
      const look: TagAppearance = {
        ...(tagColor && { color: tagColor }),
        ...(tagIcon && { icon: tagIcon }),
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
    const choices = { options: optionsOf(def.type) };
    const found =
      choices.options.find((item) => item.id === option) ??
      findOptionByName(choices, option);
    if (action === "delete") {
      if (!found) throw new Error(`${def.name} has no option “${option}”.`);
      services.ui.ask({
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
      const options = optionsOf(current.type).map((item) =>
        item.id === target.id
          ? {
              ...item,
              ...(newName?.trim() && { name: newName.trim() }),
              ...lookChange(item, color, icon),
            }
          : item,
      );
      if (!app.saveProperty(withOptions(current, options)))
        throw new Error(
          `Could not update “${target.name}”. Option names must be unique.`,
        );
    }
    const saved =
      optionsOf(propertyOf(def.id).type).find((item) => item.id === target.id) ??
      target;
    return {
      property: def.key,
      option: { id: saved.id, name: saved.name },
      added: !found,
    };
  }

  const handlers: Handlers = {
    get_app_state: () => {
      const state = deps.spaces();
      const space = activeSpaceOf(state);
      const all = notes();
      const byId = new Map(all.map((note) => [note.id, note]));
      const pages = points.pages.items();
      const ref = (key: TabKey) => {
        const parsed = parseTabKey(key);
        if (parsed?.type === "page") {
          const spec = pages.find((page) => page.id === parsed.id);
          return { id: key, title: spec ? spec.title(parsed.state) : parsed.id };
        }
        const noteId = parsed?.type === "note" ? parsed.id : key;
        return byId.has(noteId)
          ? {
              id: noteId,
              title: noteTitle(byId.get(noteId)!),
              kind: String(byId.get(noteId)!.properties.kind ?? ""),
            }
          : [];
      };
      const active = space.active;
      const activeRef = parseTabKey(active);
      const open = activeRef?.type === "note" ? byId.get(activeRef.id) : undefined;
      return {
        view: deps.settingsOpen()
          ? "settings"
          : active === activityTabKey
          ? "activity"
          : active === claudeTabKey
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
          appearance: space.look.appearance ?? "auto",
          pinned: space.pinned.flatMap(ref),
          tabs: spaceTabKeys(space).flatMap(ref),
          previewTab: space.preview,
          savedQueries: foldersOf(space),
        },
        spaces: state.spaces.map((item) => ({
          id: item.id,
          name: item.name,
          icon: item.icon,
          active: item.id === state.activeId,
          openTabs: spaceTabKeys(item).length + item.pinned.length,
        })),
        essentials: state.essentials.flatMap(ref),
        properties: definitions().map((def) => describeProperty(def, all)),
        settings: {
          appearance: app.appearance(),
          canvasTheme: services.canvas.appearance(),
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
        },
      };
    },

    find_notes: ({ query, filter, kind, limit, offset = 0 }) => {
      const parsed = filter?.trim()
        ? parseUnifiedQuery(filter, services.properties, { legacy: true })
        : null;
      if (parsed && !parsed.valid)
        throw new Error(parsed.diagnostics[0]?.message ?? "Invalid filter.");
      const candidates = notes().filter(
        (note) =>
          (!kind || note.properties.kind === kind) &&
          (!parsed || parsed.match(note, new Set(readTags(note).map(normalizeTag)))),
      );
      const text = query?.trim();
      const found = text
        ? searchNotes(candidates, text, services.properties).map(({ note }) => note)
        : candidates.sort((a, b) => noteModified(b) - noteModified(a));
      const size = limit ?? (text ? 20 : 50);
      // Format only the requested page: summaries read every property.
      const page = found.slice(offset, offset + size).map((note) =>
        text
          ? {
              ...brief(note),
              preview: notePreview(note).slice(0, 320),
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
      const rawElements =
        instance?.getSceneElements() ??
        (isKind(item, "canvas") ? item.elements : []);
      const elements = rawElements.filter((element) => !element.isDeleted);
      return {
        id: item.id,
        title: noteTitle(item),
        kind: String(item.properties.kind ?? ""),
        properties: readableProperties(services.properties, item, services.properties.visible()),
        description: noteDescription(item),
        isOpenNote: item.id === deps.activeId(),
        markdown: isKind(item, "markdown")
          ? item.text.slice(offset, offset + 16000)
          : undefined,
        source: isKind(item, "interactive")
          ? item.source.slice(offset, offset + 16000)
          : undefined,
        permissions: isKind(item, "interactive")
          ? prop(item, "interactive:permissions") ?? []
          : undefined,
        assets: isKind(item, "interactive") ? item.assets ?? [] : undefined,
        selected: instance?.getAppState().selectedElementIds,
        elements: isKind(item, "canvas")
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
        nextOffset: isKind(item, "markdown")
          ? item.text.length > offset + 16000
            ? offset + 16000
            : null
          : isKind(item, "interactive")
          ? item.source.length > offset + 16000
            ? offset + 16000
            : null
          : elements.length > offset + 100
          ? offset + 100
          : null,
      };
    },

    open_note: ({ noteId, elementId, keep }) => {
      const note = noteOf(noteId);
      services.spaces.open({ type: "note", id: note.id }, { focus: elementId, keep });
      return { opened: noteTitle(note) };
    },

    open_view: ({ view, filter, section }) => {
      if (view === "all_notes") {
        services.spaces.open(null);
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
        services.ui.openSettings(section);
      }
      return { view };
    },

    create_note: ({ kind, title, properties, markdown, open = true }) => {
      if (markdown && kind !== "markdown")
        throw new Error("Only Markdown notes take markdown content.");
      const now = Date.now();
      const resolvedTitle =
        cleanTitle(title ?? "") ||
        (kind === "canvas" ? "Untitled canvas" : "Untitled note");
      const base = assembleNote(
        newNoteId(),
        { title: resolvedTitle, kind, created: now, modified: now },
        kind === "canvas"
          ? { elements: [], files: {} }
          : { text: markdown ?? "" },
      );
      const created: Note = withValues(base, properties);
      services.notes.commit([created, ...notes()], "agent");
      deps.touchNote?.(created.id);
      if (open) services.spaces.open({ type: "note", id: created.id }, { keep: true });
      return { id: created.id, title: noteTitle(created), opened: open };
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
          if (!services.notes.setProperty(id, def.id, stored))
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
              ? readableProperties(services.properties, saved, services.properties.visible())[def.key] ?? null
              : undefined,
        };
      }
      if (!isList(def))
        throw new Error(`${def.name} holds one value. Pass value.`);
      if (!add.length && !remove.length)
        throw new Error("Pass value, or values to add or remove.");
      const wanted = new Set(ids);
      const same = (a: Scalar, b: Scalar) =>
        typeof a === "string" && typeof b === "string"
          ? a.toLowerCase() === b.toLowerCase()
          : a === b;
      const removed =
        def.type.id === "multi-select" && def.id !== "tags"
          ? remove.flatMap((item) => choiceId(def, item, false) ?? [])
          : remove;
      const updated = Date.now();
      let changed = 0;
      const next = notes().map((item) => {
        if (!wanted.has(item.id)) return item;
        const current = asList(readValue(item, def));
        const kept = current.filter(
          (current) => !removed.some((r) => same(r, current)),
        );
        const added =
          def.id === "tags"
            ? cleanTags(add).filter(
                (tag) => !kept.some((existing) => same(existing, tag)),
              )
            : def.type.id === "multi-select"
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
        return withProp(withProp(item, def.id, stored), "modified", updated);
      });
      if (changed) services.notes.commit(next, "agent");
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
        const created = app.createProperty(name, typeFor(type, itemType));
        if (!created)
          throw new Error(
            `Could not create “${name}”. Names must be unique and can't use : & | ! ( ) " # ,`,
          );
        if (icon || Object.keys(settings).length)
          app.saveProperty({
            ...propertyOf(created.id),
            ...(icon && { icon }),
            ...settings,
          });
        return { property: describeProperty(propertyOf(created.id), notes()) };
      }
      const def = propertyOf(propertyId);
      if (services.properties.get(def.id)?.read) throw new Error(`${def.name} is managed automatically.`);
      if (action === "delete") {
        if (def.owner !== "user")
          throw new Error(`${def.name} is built in and can't be deleted.`);
        services.ui.ask({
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
      if (def.owner !== "user" && (name || type || itemType))
        throw new Error(
          `${def.name} is built in. Only its icon and card settings can change.`,
        );
      const next: Property = {
        ...def,
        ...(name?.trim() && { name: name.trim() }),
        ...(type && { type: typeFor(type, itemType, def.type) }),
        ...(icon && { icon }),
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
        status: `Asked the user to confirm deleting “${noteTitle(note)}” in a dialog. It is not deleted yet.`,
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
      const count = note.text.split(find).length - 1;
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
      if (isKind(note, "interactive")) {
        if (deps.activeId() !== note.id)
          services.spaces.open({ type: "note", id: note.id }, { keep: true });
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
      if (action === "reopen_closed") return services.spaces.reopenClosed();
      if (action === "go_back") return services.spaces.back();
      if (action === "go_forward") return services.spaces.forward();
      const note = noteOf(noteId);
      const key = noteTab(note.id);
      const state = deps.spaces();
      const space = activeSpaceOf(state);
      const pinned = space.pinned.includes(key);
      const essential = state.essentials.includes(key);
      if (action === "keep") {
        if (space.preview === key) services.spaces.keep(key);
        else if (!space.tabs.includes(key) && !pinned && !essential)
          services.spaces.open({ type: "note", id: note.id }, { keep: true });
      } else if (action === "close") services.spaces.close(key);
      else if (action === "pin" || action === "unpin") {
        if (pinned !== (action === "pin")) services.spaces.togglePin(key);
      } else if (essential !== (action === "add_to_essentials"))
        services.spaces.toggleEssential(key);
      return { done: action };
    },

    switch_space: ({ spaceId }) => {
      const space = spaceOf(spaceId);
      services.spaces.switchTo(space.id);
      return { space: space.name };
    },

    create_space: ({ name, icon }) => {
      app.addSpace({ name, icon });
      const created = activeSpaceOf(deps.spaces());
      return { id: created.id, name: created.name, icon: created.icon };
    },

    edit_space: ({ spaceId, name, icon, appearance }) => {
      const space = spaceId ? spaceOf(spaceId) : activeSpaceOf(deps.spaces());
      app.editSpace(space.id, {
        ...(name && { name: name.trim() }),
        ...(icon && { icon }),
        ...(appearance && { look: { ...space.look, appearance } }),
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
      const key = noteTab(note.id);
      const target = spaceOf(spaceId);
      const state = deps.spaces();
      const holds = (space: typeof state.spaces[number]) =>
        space.pinned.includes(key) || spaceTabKeys(space).includes(key);
      const from =
        [activeSpaceOf(state), ...state.spaces].find(holds) ??
        activeSpaceOf(state);
      if (from.id !== target.id)
        app.moveTabBetweenSpaces(key, from.id, target.id);
      if (follow) services.spaces.switchTo(target.id);
      return { from: from.name, to: target.name };
    },

    manage_saved_query: ({ action, expression, name }) => {
      const queries = foldersOf(activeSpaceOf(deps.spaces()));
      const existing = findFolder(queries, expression);
      if (action === "add") {
        if (existing)
          throw new Error("A folder with that expression already exists.");
        app.setSavedQueries((items) =>
          addFolder(items, {
            id: crypto.randomUUID(),
            expression,
            name: name?.trim() || expression,
            layout: { as: "list" },
          }),
        );
        return { added: name?.trim() || expression };
      }
      if (!existing)
        throw new Error(
          `No folder has that expression. Folders: ${
            queries.map((item) => item.expression).join(", ") || "none"
          }.`,
        );
      if (action === "remove")
        app.setSavedQueries((items) => removeFolder(items, existing));
      else
        app.setSavedQueries((items) =>
          updateFolder(items, existing, {
            ...(name?.trim() && { name: name.trim() }),
          }),
        );
      return { done: action };
    },

    set_preferences: (args) => {
      // Read before writing: Solid batches signal writes until the next flush.
      const appearance = app.appearance();
      const flipped = services.canvas.appearance() !== appearance;
      if (args.appearance) app.setAppearance(args.appearance);
      if (args.canvasTheme) {
        const wantFlipped =
          args.canvasTheme !== (args.appearance ?? appearance);
        if (wantFlipped !== flipped) services.canvas.toggleTheme();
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
      if (format !== "file" && !isKind(note, "canvas"))
        throw new Error(
          "Only canvases export as SVG, PDF, or to an export target.",
        );
      if (isKind(note, "canvas")) await deps.waitForCanvas(note.id);
      else if (deps.activeId() !== note.id)
        services.spaces.open({ type: "note", id: note.id }, { keep: true });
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
      if (format === "svg") await services.canvas.exportSvg();
      else await app.exportNote(false);
      return { status: "Saved the file to the user's downloads." };
    },

    index_notes: ({ noteId }) => {
      if (noteId) noteOf(noteId);
      if (app.indexing()) return { status: "Indexing is already running." };
      void app.buildIndex(noteId);
      return { status: "Started indexing in the background." };
    },
  };

  const turn = (chatId: string): AgentTurn => ({
    chatId,
    afterTurn: deps.afterTurn,
    note: noteOf,
    touch: (id) => deps.touchNote?.(id),
    canvas: (id) => deps.waitForCanvas(id),
    withProperties: (note, values) => withValues(note, values),
  });

  const commands: CommandSpec[] = coreToolNames.map(commandFor);
  return { commands, turn };

  /** One agent tool as a command: its schema and texts, run by its handler. */
  function commandFor<T extends CoreToolName>(name: T): CommandSpec {
    const { inputSchema, description, label, detail }: CoreToolDef = coreToolDefs[name];
    return {
      id: `agent.${name}`,
      title: name.replaceAll("_", " "),
      palette: false,
      args: z.object(inputSchema),
      agent: { name, description, label, detail },
      // The bridge parsed the arguments with this tool's schema.
      run(args: ToolArgs[T]) {
        return handlers[name](args);
      },
    };
  }
}
