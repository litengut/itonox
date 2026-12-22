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
import { noteCountLabel, tagUsageCounts } from "@nox/properties/optionUsage";
import { toggleNoteInfo } from "@nox/properties/ui/NoteInfoDialog";
import { normalizeTag } from "@nox/query/tagQuery";
import { tagIcons } from "@nox/property-types/look";
import { isTemplate, noteTitle } from "@nox/core/notes";
import { parseTabKey } from "@nox/core/spaces";
import { prop, withProp } from "@nox/core/properties";
import { readTags } from "@nox/query/tags";
import { touched } from "./noteService";
import { defineExtension, extensionDialogOpen, points, type CoreServices } from "@nox/core/extensions";
import { stringArg, type CommandSpec, type ContextKeySpec, type KeybindingSpec } from "@nox/core/commands";
import { propertyCommands } from "./propertyCommands";
import { workspaceProperties } from "./workspaceProperties";

const inputFocused = () => {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
};

function workbenchSpecs(services: CoreServices) {
  const { notes, spaces, ui, library, tags, chat, aiIndex, canvas, sidebar } = services;
  const contextKeys: ContextKeySpec[] = [
    {
      key: "modalOpen",
      value: () =>
        !!(
          ui.form() ||
          extensionDialogOpen() ||
          tags.editingTag() ||
          document.querySelector('[role="dialog"][aria-modal="true"]:not(.palette)')
        ),
    },
    { key: "paletteOpen", value: ui.paletteOpen },
    { key: "settingsOpen", value: ui.settingsOpen },
    { key: "inputFocused", value: inputFocused },
    {
      key: "activeTab",
      value: () => (spaces.activeKey() === null ? "none" : spaces.activeNote() ? "note" : "page"),
    },
    {
      key: "activeNoteKind",
      value: () => {
        const note = spaces.activeNote();
        return note ? prop(note, "kind") : undefined;
      },
    },
    {
      key: "activePage",
      value: () => {
        const ref = parseTabKey(spaces.activeKey());
        return ref?.type === "page" ? ref.id : undefined;
      },
    },
    { key: "spaceCount", value: () => spaces.state().spaces.length },
    { key: "libraryReady", value: library.ready },
    { key: "hasMessage", value: () => !!ui.messageText() },
  ];

  const commands: CommandSpec[] = [
    {
      id: "workbench.palette",
      category: "Quick actions",
      title: "Command palette",
      palette: false,
      run: () => {
        ui.setPaletteQuery("");
        ui.setPaletteOpen(!ui.paletteOpen());
      },
    },
    {
      id: "workbench.allNotes",
      category: "Quick actions",
      title: "All notes",
      icon: LayoutGrid,
      run: () => spaces.open(null),
    },
    {
      id: "workbench.back",
      category: "Workspace",
      title: "Go back",
      icon: ArrowLeft,
      run: () => spaces.back(),
    },
    {
      id: "workbench.forward",
      category: "Workspace",
      title: "Go forward",
      icon: ArrowRight,
      run: () => spaces.forward(),
    },
    {
      id: "workbench.settings",
      category: "Settings and sync",
      title: "Settings",
      keywords: ["preferences", "options"],
      icon: Settings,
      run: () => (ui.settingsOpen() ? ui.closeSettings() : ui.openSettings()),
    },
    {
      id: "workbench.propertiesSettings",
      category: "Settings and sync",
      title: "Properties settings",
      icon: Tags,
      run: () => ui.openSettings("tags"),
    },
    {
      id: "workbench.toggleAppearance",
      category: "Settings and sync",
      get title() {
        return ui.appearance() === "dark" ? "Switch to light mode" : "Switch to dark mode";
      },
      keywords: ["theme", "appearance", "dark", "light"],
      get icon() {
        return ui.appearance() === "dark" ? Sun : Moon;
      },
      run: () => ui.setAppearance(ui.appearance() === "dark" ? "light" : "dark"),
    },
    {
      id: "workbench.migrateNotes",
      category: "Settings and sync",
      title: "Migrate all notes to latest format",
      icon: RefreshCw,
      when: "libraryReady",
      run: () => void library.migrate(),
    },
    {
      id: "workbench.dismissMessage",
      category: "Workspace",
      title: "Dismiss message",
      icon: X,
      when: "hasMessage",
      run: () => ui.message(""),
    },
    {
      id: "workbench.import",
      category: "Quick actions",
      title: "Import PDF, Markdown, or Excalidraw",
      icon: Upload,
      run: () => canvas.openImport(),
    },
    // ------------------------------------------------------------ notes
    {
      id: "notes.newCanvas",
      category: "Quick actions",
      title: "New canvas",
      icon: PenLine,
      run: () => notes.createAndOpen("canvas"),
    },
    {
      id: "notes.newMarkdown",
      category: "Quick actions",
      title: "New Markdown note",
      icon: FileText,
      run: () => notes.createAndOpen("markdown"),
    },
    {
      id: "notes.newInteractive",
      category: "Quick actions",
      title: "New interactive note",
      icon: Blocks,
      run: () => {
        notes.createAndOpen("interactive");
        chat.setShowClaude(true);
      },
    },
    {
      id: "notes.newFromTemplate",
      category: "Quick actions",
      title: "New note from template",
      icon: Copy,
      choices: () =>
        notes
          .all()
          .filter(isTemplate)
          .map((item) => ({ title: noteTitle(item) || "Untitled", args: { id: item.id }, icon: Copy })),
      run: (args) => notes.createFromTemplate(stringArg(args, "id")),
    },
    {
      id: "notes.deleteEmpty",
      category: "Workspace",
      title: "Delete empty notes",
      keywords: ["clean up", "cleanup", "remove", "blank", "untitled"],
      icon: Trash2,
      when: "libraryReady",
      run: () => notes.removeEmpty(),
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
        const note = spaces.activeNote();
        return note && isTemplate(note) ? "Stop using as template" : "Use as template";
      },
      icon: Copy,
      when: "activeNoteKind",
      run: () => {
        const note = spaces.activeNote();
        if (note)
          notes.edit(note.id, (item) =>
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
        const note = spaces.activeNote();
        if (note) void aiIndex.buildIndex(note.id);
      },
    },
    {
      id: "note.rename",
      category: "Current note",
      title: "Rename note",
      icon: PenLine,
      when: "activeNoteKind",
      run: () => {
        const note = spaces.activeNote();
        if (!note) return;
        ui.ask({
          title: "Rename note",
          label: "Title",
          value: noteTitle(note),
          confirm: (title) => {
            if (!title.trim()) throw new Error("Enter a title.");
            notes.rename(note.id, title.trim());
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
      run: () => void canvas.exportNote(),
    },
    {
      id: "note.delete",
      category: "Current note",
      title: "Delete note",
      keywords: ["remove", "trash"],
      icon: X,
      when: "activeNoteKind",
      run: () => {
        const note = spaces.activeNote();
        if (note) notes.remove(note.id, { ask: true });
      },
    },
    {
      id: "note.previewMarkdown",
      category: "Current note",
      get title() {
        return ui.markdownPreview() ? "Edit Markdown" : "Preview Markdown";
      },
      icon: FileText,
      when: "activeNoteKind == markdown",
      run: () => ui.setMarkdownPreview(!ui.markdownPreview()),
    },
    ...propertyCommands(services),
    // ------------------------------------------------------------- tags
    {
      id: "tags.add",
      category: "Workspace",
      title: "Add tag",
      icon: Plus,
      run: () => tags.promptAddTag(),
    },
    {
      id: "tags.customize",
      category: "Tags",
      title: "Customize tag",
      icon: PenLine,
      choices: () =>
        tags.tagOptions().map(({ name, icon }) => ({
          title: name,
          args: { tag: name },
          icon: tagIcons[icon],
          look: { property: "tags", option: name },
        })),
      run: (args) => {
        if (sidebar.mode() === "compact") sidebar.setMode("expanded");
        tags.setEditingTag(stringArg(args, "tag"));
      },
    },
    {
      id: "tags.deleteNotes",
      category: "Tags",
      title: "Delete all notes with tag",
      icon: Trash2,
      choices: () => {
        // One pass over the notes, and only once they have loaded.
        if (!library.ready()) return [];
        const usage = tagUsageCounts(notes.all());
        return tags.tagOptions().flatMap(({ name, icon }) => {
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
      run: (args) => notes.removeTagged(stringArg(args, "tag")),
    },
    {
      id: "tags.toggleOnNote",
      category: "Tags",
      title: "Add or remove tag on note",
      icon: Plus,
      when: "activeNoteKind && libraryReady",
      choices: () => {
        const note = spaces.activeNote();
        if (!note) return [];
        const noteTags = new Set(readTags(note).map(normalizeTag));
        return tags.tagOptions().map(({ name }) => {
          const title = noteTags.has(normalizeTag(name))
            ? `Remove tag from note: ${name}`
            : `Add tag to note: ${name}`;
          // Already says what it does, also outside its command.
          return { title, searchTitle: title, args: { tag: name }, icon: Plus };
        });
      },
      run: (args) => {
        const note = spaces.activeNote();
        if (note) tags.toggleTag(note.id, stringArg(args, "tag"));
      },
    },
    // ----------------------------------------------------------- Claude
    {
      id: "claude.toggle",
      category: "Claude",
      get title() {
        return chat.showClaude() ? "Hide Claude" : "Show Claude";
      },
      icon: Sparkles,
      run: () => chat.setShowClaude(!chat.showClaude()),
    },
    {
      id: "claude.toggleFullscreen",
      category: "Claude",
      get title() {
        return chat.claudeFullscreen() ? "Exit full-screen Claude" : "Full-screen Claude";
      },
      get icon() {
        return chat.claudeFullscreen() ? Minimize2 : Maximize2;
      },
      run: () => chat.setClaudeFullscreen(!chat.claudeFullscreen()),
    },
    {
      id: "claude.newChat",
      category: "Claude",
      title: "New Claude chat",
      icon: Sparkles,
      run: () => {
        chat.newChat(chat.chatId());
        chat.setShowClaude(true);
      },
    },
    {
      id: "claude.libraryChat",
      category: "Claude",
      title: "Library chat with Claude",
      icon: Sparkles,
      run: () => chat.openLibraryChat(),
    },
    {
      id: "claude.indexNotes",
      category: "Claude",
      title: "Index and summarize notes with Claude",
      icon: Search,
      run: () => void aiIndex.buildIndex(),
    },
    {
      id: "claude.showActivity",
      category: "Claude",
      title: "Show AI activity",
      icon: ScrollText,
      run: () => aiIndex.showActivity(),
    },
    {
      id: "claude.toggleAutoIndex",
      category: "Claude",
      get title() {
        return aiIndex.autoIndex()
          ? "Turn off automatic AI indexing"
          : "Turn on automatic AI indexing";
      },
      icon: Sparkles,
      run: () => aiIndex.setAutoIndex(!aiIndex.autoIndex()),
    },
    {
      id: "claude.toggleAutoTag",
      category: "Claude",
      get title() {
        return aiIndex.autoTag() ? "Turn off automatic AI tagging" : "Turn on automatic AI tagging";
      },
      icon: Tags,
      run: () => aiIndex.setAutoTag(!aiIndex.autoTag()),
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

/**
 * The workbench: the app's own commands, keys and context keys (palette,
 * settings, new notes, tags, Claude, the open note). A locked built-in
 * extension; its commands drive the app through `ext.services`.
 */
export const workbenchExtension = defineExtension({
  id: "workbench",
  name: "Workbench",
  locked: true,
  activate(ext) {
    const { contextKeys, commands, keys } = workbenchSpecs(ext.services);
    for (const key of contextKeys) ext.contribute(points.contextKeys, key);
    for (const command of commands) ext.contribute(points.commands, command);
    for (const key of keys) ext.contribute(points.keybindings, key);
    for (const property of workspaceProperties(ext.services.spaces))
      ext.contribute(points.properties, property);
  },
});
