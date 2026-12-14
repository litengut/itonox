import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ToolArgs, ToolCall, ToolName } from "@itonox/agent/tools";
import { itonox } from "@itonox/core/bridge";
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
import { normalizeTag } from "@itonox/tags/tagQuery";
import {
  isOneNoteSyncTag,
  oneNoteGroupTags,
  stripOneNoteSyncTags,
} from "@itonox/tags/tagGroups";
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
  return !!note.tags?.some((value) => {
    const lower = value.toLowerCase();
    return lower === key || lower.startsWith(key + "/");
  });
};

function summary(note: Note) {
  return {
    id: note.id,
    title: note.title,
    kind: note.kind,
    tags: note.tags ?? [],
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
      const hidden = new Set(deps.hiddenTags());
      const oneNoteTags = oneNoteGroupTags(all);
      return {
        view: deps.settingsOpen()
          ? "settings"
          : active === activityTabId
          ? "activity"
          : open
          ? "note"
          : "all_notes",
        openNote: open ? summary(open) : null,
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
          tagFolders: space.queries,
        },
        spaces: state.spaces.map((item) => ({
          id: item.id,
          name: item.name,
          icon: item.icon,
          active: item.id === state.activeId,
          openTabs: spaceTabIds(item).length + item.pinned.length,
        })),
        essentials: state.essentials.flatMap(ref),
        tags: app.categories().map((category) => ({
          tag: category.tag,
          color: category.color,
          icon: category.icon,
          automatic: category.automatic || undefined,
          oneNote: isOneNoteSyncTag(category.tag, oneNoteTags) || undefined,
          notes: all.filter((note) => hasTagOrChild(note, category.tag)).length,
          hiddenOnCards: hidden.has(normalizeTag(category.tag)) || undefined,
        })),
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
          tagIcons: app.tagIconNames,
          tagColors: `<hue>-<shade>; hues: ${tagHues.join(
            ", ",
          )}; shades: ${tagShades.join(", ")}`,
          spaceIcons,
        },
      };
    },

    list_notes: ({ tag, kind, untagged, limit = 50, offset = 0 }) => {
      const matches = notes()
        .filter(
          (note) =>
            (!kind || note.kind === kind) &&
            (!tag || hasTagOrChild(note, tag)) &&
            (!untagged ||
              !note.tags?.some(
                (value) => !value.toLowerCase().startsWith("onenote"),
              )),
        )
        .sort((a, b) => b.updated - a.updated);
      return {
        total: matches.length,
        notes: matches.slice(offset, offset + limit).map(summary),
        nextOffset: matches.length > offset + limit ? offset + limit : null,
      };
    },

    search_notes: ({ query }) =>
      searchNotes(notes(), query)
        .slice(0, 20)
        .map(({ note }) => ({
          ...summary(note),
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
        tags: item.tags ?? [],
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
      else app.openSettings(false, section);
      return { view };
    },

    create_note: ({ kind, title, tags, markdown, open = true }) => {
      if (markdown && kind !== "markdown")
        throw new Error("Only Markdown notes take markdown content.");
      const cleanedTags = tags?.length
        ? stripOneNoteSyncTags(
            parseTags(tags.join(",")),
            oneNoteGroupTags(notes()),
          )
        : [];
      const created: Note = {
        ...newNote(
          kind,
          cleanTitle(title ?? "") ||
            (kind === "canvas" ? "Untitled canvas" : "Untitled note"),
        ),
        ...(cleanedTags.length && { tags: cleanedTags }),
        ...(markdown && { markdown }),
      };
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

    set_tags: ({ noteId, tags }) => {
      const note = noteOf(noteId);
      const parsed = parseTags(tags.join(","));
      const next =
        note.oneNote && note.kind !== "interactive"
          ? parsed
          : stripOneNoteSyncTags(parsed, oneNoteGroupTags(notes()));
      app.update(note.id, (item) => ({
        ...item,
        tags: next,
        updated: Date.now(),
      }));
      return { tags: next };
    },

    update_tags: ({ noteIds, add = [], remove = [] }) => {
      const ids = new Set(
        (noteIds?.length ? noteIds : [undefined]).map((id) => noteOf(id).id),
      );
      const added = parseTags(add.join(","));
      const removed = new Set(
        parseTags(remove.join(",")).map((tag) => tag.toLowerCase()),
      );
      if (!added.length && !removed.size)
        throw new Error("Pass tags to add or remove.");
      const oneNoteTags = oneNoteGroupTags(notes());
      const updated = Date.now();
      let changed = 0;
      const next = notes().map((item) => {
        if (!ids.has(item.id)) return item;
        const allowed =
          item.oneNote && item.kind !== "interactive"
            ? added
            : stripOneNoteSyncTags(added, oneNoteTags);
        const kept = (item.tags ?? []).filter(
          (tag) => !removed.has(tag.toLowerCase()),
        );
        const lower = new Set(kept.map((tag) => tag.toLowerCase()));
        const tags = [
          ...kept,
          ...allowed.filter((tag) => !lower.has(tag.toLowerCase())),
        ];
        if (
          tags.length === (item.tags ?? []).length &&
          tags.every((tag, index) => tag === item.tags?.[index])
        )
          return item;
        changed++;
        return { ...item, tags, updated };
      });
      if (changed) app.commit(next);
      return { notes: ids.size, changed };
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

    manage_tag_folder: ({ action, expression, name, tree }) => {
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

    customize_tag: ({ tag, color, icon, folder, hiddenOnCards }) => {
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
          `Unknown tag icon. Use one of: ${app.tagIconNames.join(", ")}.`,
        );
      const look: TagAppearance = {
        ...(color && { color: color as TagColor }),
        ...(icon && { icon: icon as Category["icon"] }),
        ...(folder !== undefined && { folder }),
      };
      const category = categoryOf(tag);
      if (category?.automatic && Object.keys(look).length)
        throw new Error(
          `“${category.tag}” is an automatic tag and can't be customized.`,
        );
      if (category) {
        if (Object.keys(look).length) app.setTagAppearance(category.tag, look);
      } else app.addTag(tag, look);
      if (hiddenOnCards !== undefined) {
        const key = normalizeTag(category?.tag ?? tag);
        const hidden = deps.hiddenTags().filter((item) => item !== key);
        app.setHiddenOverviewTags(hiddenOnCards ? [...hidden, key] : hidden);
      }
      return { tag: category?.tag ?? parseTags(tag)[0], added: !category };
    },

    rename_tag: ({ tag, newName }) => ({ tag: app.renameTagTo(tag, newName) }),

    remove_tag_from_sidebar: ({ tag }) => {
      const key = normalizeTag(tag);
      const saved = deps
        .categories()
        .find((item) => normalizeTag(item.tag) === key);
      if (!saved)
        throw new Error("That tag has no sidebar settings to remove.");
      app.removeCategory(saved.tag);
      const stillUsed = notes().some((note) => hasTagOrChild(note, saved.tag));
      return {
        removed: saved.tag,
        note: stillUsed
          ? "Notes still carry this tag, so it stays listed with default settings."
          : undefined,
      };
    },

    delete_tag: ({ tag }) => {
      const category = categoryOf(tag);
      if (!category) throw new Error(`No tag named “${tag}”.`);
      app.deleteTag(category.tag);
      return {
        status: `Asked the user to confirm deleting “${category.tag}” in a dialog.`,
      };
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
        throw new Error("Only canvases export as SVG, PDF, or to OneNote.");
      if (note.kind === "canvas") await deps.waitForCanvas(note.id);
      else if (deps.activeId() !== note.id) app.open(note.id, undefined, true);
      if (format === "pdf") {
        app.setPdfExportOpen(true);
        return { status: "Opened the PDF export dialog for the user." };
      }
      if (format === "onenote") {
        app.setOneNoteExportOpen(true);
        return { status: "Opened the OneNote export dialog for the user." };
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
      deps.afterTurn(() => void app.syncNotes());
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

    interactive_docs: ({ topic }) => itonox.interactive.docs(topic),

    create_interactive_note: async ({
      title,
      source,
      tags,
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
      const cleanedTags = tags?.length
        ? stripOneNoteSyncTags(
            parseTags(tags.join(",")),
            oneNoteGroupTags(notes()),
          )
        : [];
      if (cleanedTags.length) created.tags = cleanedTags;
      trustSource(created.id, source, created.interactive.meta.permissions);
      app.commit([created, ...notes()]);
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
        tags: note.tags ?? [],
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
