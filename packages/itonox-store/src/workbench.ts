import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Blocks,
  Copy,
  FileText,
  Info,
  LayoutGrid,
  Moon,
  PenLine,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sun,
  Tags,
  Trash2,
  Maximize2,
  Minimize2,
  Upload,
  X,
} from "lucide";
import { noteCountLabel, tagUsageCounts } from "@itonox/properties/optionUsage";
import { toggleNoteInfo } from "@itonox/properties/ui/NoteInfoDialog";
import { normalizeTag } from "@itonox/query/tagQuery";
import { tagIcons } from "@itonox/property-types/look";
import { isTemplate, noteTitle } from "@itonox/core/notes";
import { parseTabKey } from "@itonox/core/spaces";
import { prop, withProp } from "@itonox/core/properties";
import { readTags } from "@itonox/query/tags";
import { touched } from "./noteService";
import { defineExtension, extensionDialogOpen, points } from "@itonox/core/extensions";
import { stringArg, type CommandSpec, type ContextKeySpec, type KeybindingSpec } from "@itonox/core/commands";
import { propertyCommands } from "./propertyCommands";
import { workspaceProperties } from "./workspaceProperties";
import type { AppStore } from "./types";

const inputFocused = () => {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
};

function workbenchSpecs(app: AppStore) {
  const contextKeys: ContextKeySpec[] = [
    {
      key: "modalOpen",
      value: () =>
        !!(
          app.form() ||
          extensionDialogOpen() ||
          app.editingTag() ||
          document.querySelector('[role="dialog"][aria-modal="true"]:not(.palette)')
        ),
    },
    { key: "paletteOpen", value: app.paletteOpen },
    { key: "settingsOpen", value: app.settingsOpen },
    { key: "inputFocused", value: inputFocused },
    {
      key: "activeTab",
      value: () => (app.active() === null ? "none" : app.activeNote() ? "note" : "page"),
    },
    {
      key: "activeNoteKind",
      value: () => {
        const note = app.activeNote();
        return note ? prop(note, "kind") : undefined;
      },
    },
    {
      key: "activePage",
      value: () => {
        const ref = parseTabKey(app.active());
        return ref?.type === "page" ? ref.id : undefined;
      },
    },
    { key: "spaceCount", value: () => app.spaces().length },
    { key: "libraryReady", value: app.ready },
    { key: "hasMessage", value: () => !!app.message() },
  ];

  const commands: CommandSpec[] = [
    {
      id: "workbench.palette",
      category: "Quick actions",
      title: "Command palette",
      palette: false,
      run: () => {
        app.setPaletteQuery("");
        app.setPaletteOpen(!app.paletteOpen());
      },
    },
    {
      id: "workbench.allNotes",
      category: "Quick actions",
      title: "All notes",
      icon: LayoutGrid,
      run: () => app.open(null),
    },
    {
      id: "workbench.back",
      category: "Workspace",
      title: "Go back",
      icon: ArrowLeft,
      run: () => app.goBack(),
    },
    {
      id: "workbench.forward",
      category: "Workspace",
      title: "Go forward",
      icon: ArrowRight,
      run: () => app.goForward(),
    },
    {
      id: "workbench.settings",
      category: "Settings and sync",
      title: "Settings",
      keywords: ["preferences", "options"],
      icon: Settings,
      run: () => (app.settingsOpen() ? app.closeSettings() : app.openSettings()),
    },
    {
      id: "workbench.propertiesSettings",
      category: "Settings and sync",
      title: "Properties settings",
      icon: Tags,
      run: () => app.openSettings("tags"),
    },
    {
      id: "workbench.toggleAppearance",
      category: "Settings and sync",
      get title() {
        return app.appearance() === "dark" ? "Switch to light mode" : "Switch to dark mode";
      },
      keywords: ["theme", "appearance", "dark", "light"],
      get icon() {
        return app.appearance() === "dark" ? Sun : Moon;
      },
      run: () => app.setAppearance(app.appearance() === "dark" ? "light" : "dark"),
    },
    {
      id: "workbench.migrateNotes",
      category: "Settings and sync",
      title: "Migrate all notes to latest format",
      icon: RefreshCw,
      when: "libraryReady",
      run: () => void app.migrateNotes(),
    },
    {
      id: "workbench.dismissMessage",
      category: "Workspace",
      title: "Dismiss message",
      icon: X,
      when: "hasMessage",
      run: () => app.setMessage(""),
    },
    {
      id: "workbench.import",
      category: "Quick actions",
      title: "Import PDF, Markdown, or Excalidraw",
      icon: Upload,
      run: () => app.openImport(),
    },
    // ------------------------------------------------------------ notes
    {
      id: "notes.newCanvas",
      category: "Quick actions",
      title: "New canvas",
      icon: PenLine,
      run: () => app.create("canvas"),
    },
    {
      id: "notes.newMarkdown",
      category: "Quick actions",
      title: "New Markdown note",
      icon: FileText,
      run: () => app.create("markdown"),
    },
    {
      id: "notes.newInteractive",
      category: "Quick actions",
      title: "New interactive note",
      icon: Blocks,
      run: () => {
        app.create("interactive");
        app.setShowClaude(true);
      },
    },
    {
      id: "notes.newFromTemplate",
      category: "Quick actions",
      title: "New note from template",
      icon: Copy,
      choices: () =>
        app
          .notes()
          .filter(isTemplate)
          .map((item) => ({ title: noteTitle(item) || "Untitled", args: { id: item.id }, icon: Copy })),
      run: (args) => app.createFromTemplate(stringArg(args, "id")),
    },
    {
      id: "notes.deleteEmpty",
      category: "Workspace",
      title: "Delete empty notes",
      keywords: ["clean up", "cleanup", "remove", "blank", "untitled"],
      icon: Trash2,
      when: "libraryReady",
      run: () => app.deleteEmptyNotes(),
    },
    // --------------------------------------------------------- current note
    {
      id: "note.info",
      category: "Current note",
      title: "Note information",
      icon: Info,
      when: "activeNoteKind",
      run: () => toggleNoteInfo(),
    },
    {
      id: "note.toggleTemplate",
      category: "Current note",
      get title() {
        const note = app.activeNote();
        return note && isTemplate(note) ? "Stop using as template" : "Use as template";
      },
      icon: Copy,
      when: "activeNoteKind",
      run: () => {
        const note = app.activeNote();
        if (note)
          app.update(note.id, (item) =>
            touched(withProp(item, "template", isTemplate(item) ? undefined : true)),
          );
      },
    },
    {
      id: "note.regenerateSummary",
      category: "Current note",
      title: "Regenerate AI summary and tags",
      icon: Sparkles,
      when: "activeNoteKind",
      run: () => {
        const note = app.activeNote();
        if (note) void app.buildIndex(note.id);
      },
    },
    {
      id: "note.rename",
      category: "Current note",
      title: "Rename note",
      icon: PenLine,
      when: "activeNoteKind",
      run: () => {
        const note = app.activeNote();
        if (!note) return;
        app.ask({
          title: "Rename note",
          label: "Title",
          value: noteTitle(note),
          confirm: (title) => {
            if (!title.trim()) throw new Error("Enter a title.");
            app.renameNote(note.id, title.trim());
          },
        });
      },
    },
    {
      id: "note.export",
      category: "Current note",
      title: "Export note",
      icon: ArrowDownToLine,
      when: "activeNoteKind",
      run: () => void app.exportNote(),
    },
    {
      id: "note.delete",
      category: "Current note",
      title: "Delete note",
      keywords: ["remove", "trash"],
      icon: X,
      when: "activeNoteKind",
      run: () => {
        const note = app.activeNote();
        if (note) app.deleteNote(note.id);
      },
    },
    {
      id: "note.previewMarkdown",
      category: "Current note",
      get title() {
        return app.markdownPreview() ? "Edit Markdown" : "Preview Markdown";
      },
      icon: FileText,
      when: "activeNoteKind == markdown",
      run: () => app.setMarkdownPreview(!app.markdownPreview()),
    },
    ...propertyCommands(app),
    // ------------------------------------------------------------- tags
    {
      id: "tags.add",
      category: "Workspace",
      title: "Add tag",
      icon: Plus,
      run: () => app.promptAddTag(),
    },
    {
      id: "tags.customize",
      category: "Tags",
      title: "Customize tag",
      icon: PenLine,
      choices: () =>
        app.tagOptions().map(({ name, icon }) => ({
          title: name,
          args: { tag: name },
          icon: tagIcons[icon],
          look: { property: "tags", option: name },
        })),
      run: (args) => {
        if (app.sidebarMode() === "compact") app.setSidebarMode("expanded");
        app.setEditingTag(stringArg(args, "tag"));
      },
    },
    {
      id: "tags.deleteNotes",
      category: "Tags",
      title: "Delete all notes with tag",
      icon: Trash2,
      choices: () => {
        // One pass over the notes, and only once they have loaded.
        if (!app.ready()) return [];
        const usage = tagUsageCounts(app.notes());
        return app.tagOptions().flatMap(({ name, icon }) => {
          const count = usage.get(normalizeTag(name)) ?? 0;
          return count > 0
            ? [
                {
                  title: `${name} (${noteCountLabel(count)})`,
                  args: { tag: name },
                  icon: tagIcons[icon],
                  look: { property: "tags", option: name },
                },
              ]
            : [];
        });
      },
      run: (args) => app.deleteNotesWithTag(stringArg(args, "tag")),
    },
    {
      id: "tags.toggleOnNote",
      category: "Tags",
      title: "Add or remove tag on note",
      icon: Plus,
      when: "activeNoteKind && libraryReady",
      choices: () => {
        const note = app.activeNote();
        if (!note) return [];
        const noteTags = new Set(readTags(note).map(normalizeTag));
        return app.tagOptions().map(({ name }) => {
          const title = noteTags.has(normalizeTag(name))
            ? `Remove tag from note: ${name}`
            : `Add tag to note: ${name}`;
          // Already says what it does, also outside its command.
          return { title, searchTitle: title, args: { tag: name }, icon: Plus };
        });
      },
      run: (args) => {
        const note = app.activeNote();
        if (note) app.toggleTag(note.id, stringArg(args, "tag"));
      },
    },
    // ----------------------------------------------------------- Claude
    {
      id: "claude.toggle",
      category: "Claude",
      get title() {
        return app.showClaude() ? "Hide Claude" : "Show Claude";
      },
      icon: Sparkles,
      run: () => app.setShowClaude(!app.showClaude()),
    },
    {
      id: "claude.toggleFullscreen",
      category: "Claude",
      get title() {
        return app.claudeFullscreen() ? "Exit full-screen Claude" : "Full-screen Claude";
      },
      get icon() {
        return app.claudeFullscreen() ? Minimize2 : Maximize2;
      },
      run: () => app.setClaudeFullscreen(!app.claudeFullscreen()),
    },
    {
      id: "claude.newChat",
      category: "Claude",
      title: "New Claude chat",
      icon: Sparkles,
      run: () => {
        app.newChat(app.chatId());
        app.setShowClaude(true);
      },
    },
    {
      id: "claude.libraryChat",
      category: "Claude",
      title: "Library chat with Claude",
      icon: Sparkles,
      run: () => app.openLibraryChat(),
    },
    {
      id: "claude.indexNotes",
      category: "Claude",
      title: "Index and summarize notes with Claude",
      icon: Search,
      run: () => void app.buildIndex(),
    },
    {
      id: "claude.showActivity",
      category: "Claude",
      title: "Show AI activity",
      icon: ScrollText,
      run: () => app.showActivity(),
    },
    {
      id: "claude.toggleAutoIndex",
      category: "Claude",
      get title() {
        return app.autoIndex()
          ? "Turn off automatic AI indexing"
          : "Turn on automatic AI indexing";
      },
      icon: Sparkles,
      run: () => app.setAutoIndex(!app.autoIndex()),
    },
    {
      id: "claude.toggleAutoTag",
      category: "Claude",
      get title() {
        return app.autoTag() ? "Turn off automatic AI tagging" : "Turn on automatic AI tagging";
      },
      icon: Tags,
      run: () => app.setAutoTag(!app.autoTag()),
    },
  ];

  const keys: KeybindingSpec[] = [
    { key: "Mod+K", command: "workbench.palette" },
    { key: "Mod+O", command: "workbench.allNotes" },
    { key: "Mod+[", command: "workbench.back", when: "!canvasFocused && !inputFocused" },
    { key: "Mod+]", command: "workbench.forward", when: "!canvasFocused && !inputFocused" },
    { key: "Mod+,", command: "workbench.settings" },
    { key: "Mod+Shift+O", command: "workbench.import" },
    { key: "Mod+T", command: "notes.newCanvas" },
    { key: "Mod+N", command: "notes.newCanvas" },
    { key: "Mod+Shift+N", command: "notes.newMarkdown" },
    { key: "Mod+I", command: "note.info", when: "activeNoteKind && !inputFocused" },
    { key: "Mod+Shift+P", command: "note.previewMarkdown", when: "activeNoteKind == markdown" },
    { key: "Mod+Shift+A", command: "tags.add" },
    { key: "Mod+Shift+J", command: "claude.toggle" },
    { key: "Mod+Shift+R", command: "claude.toggle" },
    { key: "Mod+Shift+F", command: "claude.toggleFullscreen" },
  ];

  return { contextKeys, commands, keys };
}

/** Store access for the built-in workbench extension. */
export type WorkbenchService = {
  store: AppStore;
};

declare module "@itonox/core/extensions/services" {
  interface Services {
    workbench: WorkbenchService;
  }
}

/**
 * The workbench: the app's own commands, keys and context keys (palette,
 * settings, new notes, tags, Claude, the open note). A locked built-in
 * extension; its commands drive the store via `ext.services.workbench`.
 */
export const workbenchExtension = defineExtension({
  id: "workbench",
  name: "Workbench",
  locked: true,
  activate(ext) {
    const workbench = ext.services.workbench;
    if (!workbench)
      throw new Error("Workbench extension requires the workbench service.");
    const { contextKeys, commands, keys } = workbenchSpecs(workbench.store);
    for (const key of contextKeys) ext.contribute(points.contextKeys, key);
    for (const command of commands) ext.contribute(points.commands, command);
    for (const key of keys) ext.contribute(points.keybindings, key);
    for (const property of workspaceProperties(workbench.store))
      ext.contribute(points.properties, property);
  },
});
