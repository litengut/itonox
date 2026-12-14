import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Blocks,
  BookOpen,
  Briefcase,
  Camera,
  Code,
  Command as CommandIcon,
  Component,
  Copy,
  FileText,
  FlaskConical,
  FolderInput,
  GitBranch,
  Globe,
  GraduationCap,
  Heart,
  Home,
  Layers,
  LayoutGrid,
  Leaf,
  Lightbulb,
  Moon,
  Mountain,
  Music,
  Palette,
  PanelLeft,
  PanelTop,
  PenLine,
  PenTool,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Rocket,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Tags,
  Trash2,
  Upload,
  X,
  type IconNode,
} from "lucide";
import { openOneNoteMappingDebug } from "@itonox/onenote-sync/ui/OneNoteMappingDialog";
import { pullFromOneNote } from "@itonox/onenote-sync/ui/OneNoteUI";
import { insertInteractiveEmbed } from "@itonox/interactive/renderer/embed";
import { isTemplate, parseTags, templateTag } from "@itonox/notes";
import { openComponentLibrary } from "@itonox/interactive/components/open";
import { tagIcons } from "@itonox/tags/sidebarModel";
import { getEffectiveKeys, keyComboToLabel } from "@itonox/core/keybindings";
import type { SpaceIcon } from "@itonox/core/spaces";
import { type AppStore, type LayoutCommand } from "./types";

/** The Lucide icon for each icon a space can use. */
export const spaceIconNodes: Record<SpaceIcon, IconNode> = {
  Sparkles,
  Briefcase,
  BookOpen,
  GraduationCap,
  FlaskConical,
  Code,
  PenTool,
  Lightbulb,
  Heart,
  Home,
  Globe,
  Music,
  Camera,
  Leaf,
  Mountain,
  Rocket,
};

const canvasTools = [
  { label: "Selection tool", type: "selection" },
  { label: "Text tool", type: "text" },
  { label: "Rectangle tool", type: "rectangle" },
  { label: "Arrow tool", type: "arrow" },
  { label: "Freehand tool", type: "freedraw" },
  { label: "Eraser tool", type: "eraser" },
] as const;

/** Every command the palette and the keyboard handler know. Reads the store reactively. */
export function buildCommands(app: AppStore): LayoutCommand[] {
  const note = app.activeNote();
  const appearance = app.appearance();
  const spaces = app.spaces();
  const space = app.activeSpace();
  const categories = app.categories();
  const compact = app.sidebarMode() === "compact";
  const autoIndex = app.autoIndex();
  const autoTag = app.autoTag();
  const showClaude = app.showClaude();
  const overrides = app.keybindings();
  const getApi = () => app.canvasApi();
  const keyLabel = (id: string) => {
    const first = getEffectiveKeys(id, overrides)[0];
    return first ? keyComboToLabel(first) : undefined;
  };

  const commands: LayoutCommand[] = [
    {
      id: "all-notes",
      group: "Quick actions",
      label: "All notes",
      icon: LayoutGrid,
      shortcutLabel: keyLabel("all-notes"),
      run: () => app.open(null),
    },
    {
      id: "toggle-compact",
      group: "Workspace",
      label: "Toggle compact mode",
      icon: PanelLeft,
      shortcutLabel: keyLabel("toggle-compact"),
      run: app.toggleSidebar,
    },
    {
      id: "toggle-sidebar",
      group: "Workspace",
      label: app.sidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar",
      icon: PanelLeft,
      shortcutLabel: keyLabel("toggle-sidebar"),
      run: app.toggleSidebarCollapsed,
    },
    {
      group: "Workspace",
      label:
        app.collapsedStyle() === "rail"
          ? "Hide sidebar when collapsed"
          : "Collapse to icon rail",
      icon: PanelLeft,
      run: app.toggleCollapsedStyle,
    },
    {
      group: "Workspace",
      label:
        app.tabLayout() === "horizontal"
          ? "Show tabs in the sidebar"
          : "Show tabs on top (horizontal tabs)",
      icon: PanelTop,
      shortcut: "Shift+H",
      run: app.toggleTabLayout,
    },
    {
      id: "add-tag",
      group: "Workspace",
      label: "Add tag",
      icon: Plus,
      shortcutLabel: keyLabel("add-tag"),
      run: app.addCategory,
    },
    {
      id: "reopen-tab",
      group: "Workspace",
      label: "Reopen closed tab",
      icon: FileText,
      shortcutLabel: keyLabel("reopen-tab"),
      run: app.reopenTab,
    },
    {
      id: "go-back",
      group: "Workspace",
      label: "Go back",
      icon: ArrowLeft,
      shortcutLabel: keyLabel("go-back"),
      run: app.goBack,
    },
    {
      id: "go-forward",
      group: "Workspace",
      label: "Go forward",
      icon: ArrowRight,
      shortcutLabel: keyLabel("go-forward"),
      run: app.goForward,
    },
    {
      group: "Spaces",
      label: "New space",
      icon: Layers,
      run: app.addSpace,
    },
    {
      id: "next-space",
      group: "Spaces",
      label: "Next space",
      icon: ArrowRight,
      shortcutLabel: keyLabel("next-space"),
      run: () => void app.switchSpaceBy(1),
    },
    {
      id: "prev-space",
      group: "Spaces",
      label: "Previous space",
      icon: ArrowLeft,
      shortcutLabel: keyLabel("prev-space"),
      run: () => void app.switchSpaceBy(-1),
    },
    {
      group: "Spaces",
      label: "Edit space theme",
      icon: Palette,
      run: () => app.openThemeEditor(space.id),
    },
    {
      group: "Spaces",
      label: "Rename space",
      icon: PenLine,
      run: () =>
        app.ask({
          title: "Rename space",
          label: "Space name",
          value: space.name,
          confirm: (value) => {
            const name = value.trim();
            if (!name) throw new Error("Enter a space name.");
            app.editSpace(space.id, { name });
          },
        }),
    },
    {
      id: "git-sync",
      group: "Settings and sync",
      label: "Sync notes with Git",
      icon: RefreshCw,
      shortcutLabel: keyLabel("git-sync"),
      run: () => void app.syncNotes(),
    },
    {
      group: "Settings and sync",
      label: "Git sync settings",
      icon: GitBranch,
      run: () => void app.showGitSettings(),
    },
    {
      id: "open-settings",
      group: "Settings and sync",
      label: "Settings",
      icon: Settings,
      shortcutLabel: keyLabel("open-settings"),
      run: () =>
        app.settingsOpen() ? app.closeSettings() : app.openSettings(),
    },
    {
      group: "Settings and sync",
      label: "Tag settings",
      icon: Tags,
      run: () => app.openSettings(false, "tags"),
    },
    {
      group: "Settings and sync",
      label: "Sync OneNote notebooks",
      icon: RefreshCw,
      run: () => app.openSettings(true),
    },
    {
      group: "Settings and sync",
      label: "Force sync OneNote notebooks",
      icon: RefreshCw,
      run: () => app.openSettings("force"),
    },
    {
      group: "Settings and sync",
      label: "Pull from OneNote (download only)",
      icon: RefreshCw,
      run: () => void pullFromOneNote(app),
    },
    ...(app.activeNote()?.oneNote && app.activeNote()?.kind === "canvas"
      ? [
          {
            group: "Settings and sync" as const,
            label: "Debug OneNote mapping",
            icon: Search,
            run: openOneNoteMappingDebug,
          },
        ]
      : []),
    {
      group: "Settings and sync",
      label:
        appearance === "dark" ? "Switch to light mode" : "Switch to dark mode",
      icon: appearance === "dark" ? Sun : Moon,
      run: () => app.setAppearance(appearance === "dark" ? "light" : "dark"),
    },
    {
      id: "toggle-canvas-theme",
      group: "Settings and sync",
      label:
        app.canvasAppearance() === "dark"
          ? "Switch canvas to light theme"
          : "Switch canvas to dark theme",
      icon: app.canvasAppearance() === "dark" ? Sun : Moon,
      shortcutLabel: keyLabel("toggle-canvas-theme"),
      run: app.toggleCanvasTheme,
    },
    {
      id: "new-canvas",
      group: "Quick actions",
      label: "New canvas",
      icon: PenLine,
      shortcutLabel: keyLabel("new-canvas"),
      run: () => app.create("canvas"),
    },
    {
      id: "new-markdown",
      group: "Quick actions",
      label: "New Markdown note",
      icon: FileText,
      shortcutLabel: keyLabel("new-markdown"),
      run: () => app.create("markdown"),
    },
    {
      id: "new-interactive",
      group: "Quick actions",
      label: "New interactive note",
      icon: Blocks,
      run: () => {
        app.create("interactive");
        app.setShowClaude(true);
      },
    },
    {
      id: "new-from-template",
      group: "Quick actions",
      label: "New note from template",
      icon: Copy,
      run: () => {},
      options: app
        .notes()
        .filter(isTemplate)
        .map((item) => ({
          group: "Quick actions" as const,
          label: item.title || "Untitled",
          icon: Copy,
          run: () => app.createFromTemplate(item.id),
        })),
    },
    {
      id: "component-library",
      group: "Workspace",
      label: "Component library",
      icon: Component,
      run: () => openComponentLibrary(),
    },
    {
      id: "import-file",
      group: "Quick actions",
      label: "Import PDF, Markdown, or Excalidraw",
      icon: Upload,
      shortcutLabel: keyLabel("import-file"),
      run: app.openImport,
    },
    {
      id: "toggle-claude",
      group: "Claude",
      label: showClaude ? "Hide Claude" : "Show Claude",
      icon: Sparkles,
      shortcutLabel: keyLabel("toggle-claude"),
      run: () => app.setShowClaude(!showClaude),
    },
    {
      group: "Claude",
      label: "New Claude chat",
      icon: Sparkles,
      run: () => {
        app.newChat(app.chatId());
        app.setShowClaude(true);
      },
    },
    {
      group: "Claude",
      label: "Library chat with Claude",
      icon: Sparkles,
      run: app.openLibraryChat,
    },
    {
      group: "Claude",
      label: "Index and summarize notes with Claude",
      icon: Search,
      run: () => void app.buildIndex(),
    },
    {
      group: "Claude",
      label: "Show AI activity",
      icon: ScrollText,
      run: app.showActivity,
    },
    {
      group: "Claude",
      label: autoIndex
        ? "Turn off automatic AI indexing"
        : "Turn on automatic AI indexing",
      icon: Sparkles,
      run: () => app.setAutoIndex(!autoIndex),
    },
    {
      group: "Claude",
      label: autoTag
        ? "Turn off automatic AI tagging"
        : "Turn on automatic AI tagging",
      icon: Tags,
      run: () => app.setAutoTag(!autoTag),
    },
  ];

  if (spaces.length > 1)
    commands.push({
      group: "Spaces",
      label: "Switch to space",
      icon: Layers,
      run: () => {},
      options: spaces
        .filter((item) => item.id !== space.id)
        .map((item) => ({
          group: "Spaces" as const,
          label: item.name,
          icon: spaceIconNodes[item.icon] ?? Layers,
          run: () => app.switchSpace(item.id),
        })),
    });

  if (note) {
    const pinned = space.pinned.includes(note.id);
    const essential = app.spacesState().essentials.includes(note.id);
    commands.push(
      {
        id: "keep-note",
        group: "Current note",
        label: "Keep note open",
        icon: Pin,
        shortcutLabel: keyLabel("keep-note"),
        run: () => app.keepTab(note.id),
      },
      {
        id: "close-tab",
        group: "Current note",
        label: "Close active note tab",
        icon: X,
        shortcutLabel: keyLabel("close-tab"),
        run: () => app.closeTab(note.id),
      },
      {
        group: "Spaces",
        label: pinned ? "Unpin note" : "Pin note in space",
        icon: pinned ? PinOff : Pin,
        run: () => app.togglePin(note.id),
      },
      {
        group: "Spaces",
        label: essential ? "Remove from Essentials" : "Add to Essentials",
        icon: Star,
        run: () => app.toggleEssential(note.id),
      },
      {
        group: "Current note",
        label: isTemplate(note) ? "Stop using as template" : "Use as template",
        icon: Copy,
        run: () =>
          app.update(note.id, (item) => ({
            ...item,
            tags: isTemplate(item)
              ? (item.tags ?? []).filter(
                  (tag) => tag.toLowerCase() !== templateTag,
                )
              : [...(item.tags ?? []), templateTag],
            updated: Date.now(),
          })),
      },
      {
        group: "Current note",
        label: "Regenerate AI summary and tags",
        icon: Sparkles,
        run: () => void app.buildIndex(note.id),
      },
      {
        group: "Current note",
        label: "Edit note tags",
        icon: Tags,
        run: () =>
          app.ask({
            title: "Edit tags",
            label: "Tags",
            detail: "Separate tags with commas.",
            value: (note.tags ?? []).join(", "),
            confirm: (value) =>
              app.update(note.id, (item) => ({
                ...item,
                tags: parseTags(value),
              })),
          }),
      },
      {
        group: "Current note",
        label: "Rename note",
        icon: PenLine,
        run: () =>
          app.ask({
            title: "Rename note",
            label: "Title",
            value: note.title,
            confirm: (title) => {
              if (!title.trim()) throw new Error("Enter a title.");
              app.renameNote(note.id, title.trim());
            },
          }),
      },
      {
        group: "Current note",
        label: "Export note",
        icon: ArrowDownToLine,
        run: () => void app.exportNote(),
      },
      {
        group: "Current note",
        label: "Delete note",
        icon: X,
        run: () => app.deleteNote(note.id),
      },
    );
    if (spaces.length > 1)
      commands.push({
        group: "Spaces",
        label: "Move note to space",
        icon: FolderInput,
        run: () => {},
        options: spaces
          .filter((item) => item.id !== space.id)
          .map((item) => ({
            group: "Spaces" as const,
            label: item.name,
            icon: spaceIconNodes[item.icon] ?? Layers,
            run: () => app.moveTabToSpace(note.id, item.id),
          })),
      });
  }

  if (note?.kind === "canvas") {
    const interactiveNotes = app
      .notes()
      .filter((item) => item.kind === "interactive");
    if (interactiveNotes.length) {
      commands.push({
        id: "embed-interactive",
        group: "Canvas",
        label: "Embed interactive note",
        icon: Blocks,
        run: () => {},
        options: interactiveNotes.map((item) => ({
          group: "Canvas" as const,
          label: item.title || "Untitled",
          icon: Blocks,
          run: () => {
            const api = getApi();
            if (api) insertInteractiveEmbed(api, item.id);
          },
        })),
      });
    }
    commands.push(
      ...canvasTools.map(({ label, type }) => ({
        group: "Canvas" as const,
        label,
        icon: PenLine,
        run: () => getApi()?.setActiveTool({ type }),
      })),
      {
        group: "Canvas",
        label: "Excalidraw commands",
        icon: CommandIcon,
        run: () =>
          requestAnimationFrame(() =>
            getApi()?.updateScene({
              appState: { openDialog: { name: "commandPalette" } },
            }),
          ),
      },
      {
        group: "Canvas",
        label: "Undo canvas edit",
        icon: PenLine,
        run: () => getApi()?.history.undo(),
      },
      {
        group: "Canvas",
        label: "Redo canvas edit",
        icon: PenLine,
        run: () => getApi()?.history.redo(),
      },
      {
        group: "Canvas",
        label: "Export canvas as PDF",
        icon: ArrowDownToLine,
        run: () => app.setPdfExportOpen(true),
      },
      {
        group: "Canvas",
        label: "Export canvas as SVG",
        icon: ArrowDownToLine,
        run: () => void app.exportNote(true),
      },
      {
        group: "Canvas",
        label: "Export canvas to OneNote",
        icon: Upload,
        run: () => app.setOneNoteExportOpen(true),
      },
      {
        group: "Canvas",
        label: "Fit canvas to content",
        icon: LayoutGrid,
        run: () =>
          getApi()?.scrollToContent(undefined, {
            fitToViewport: true,
            animate: true,
          }),
      },
    );
  }

  if (note?.kind === "markdown") {
    const previewing = app.markdownPreview();
    commands.push({
      id: "preview-markdown",
      group: "Current note",
      label: previewing ? "Edit Markdown" : "Preview Markdown",
      icon: FileText,
      shortcutLabel: keyLabel("preview-markdown"),
      run: () => app.setMarkdownPreview(!previewing),
    });
  }

  if (categories.length)
    commands.push({
      group: "Tags",
      label: "Customize tag",
      icon: PenLine,
      run: () => {},
      options: categories.map(({ tag, color, icon }) => ({
        group: "Tags" as const,
        label: tag,
        icon: tagIcons[icon],
        color,
        run: () => {
          if (compact) app.setSidebarMode("expanded");
          app.setEditingTag(tag);
        },
      })),
    });

  const notes = app.notes();
  const tagged = categories
    .map((category) => ({
      ...category,
      count: notes.filter((item) =>
        item.tags?.some(
          (value) => value.toLowerCase() === category.tag.toLowerCase(),
        ),
      ).length,
    }))
    .filter(({ count }) => count > 0);
  if (tagged.length && app.ready())
    commands.push({
      group: "Tags",
      label: "Delete all notes with tag",
      icon: Trash2,
      run: () => {},
      options: tagged.map(({ tag, color, icon, count }) => ({
        group: "Tags" as const,
        label: `${tag} (${count} ${count === 1 ? "note" : "notes"})`,
        icon: tagIcons[icon],
        color,
        run: () => app.deleteNotesWithTag(tag),
      })),
    });

  if (note && app.ready())
    for (const { tag, automatic } of categories) {
      if (automatic) continue;
      const has = note.tags?.some(
        (value) => value.toLowerCase() === tag.toLowerCase(),
      );
      commands.push({
        group: "Tags",
        label: has ? `Remove tag from note: ${tag}` : `Add tag to note: ${tag}`,
        icon: Plus,
        run: () => app.toggleTag(note.id, tag),
      });
    }

  if (app.message())
    commands.push({
      group: "Workspace",
      label: "Dismiss message",
      icon: X,
      run: () => app.setMessage(""),
    });

  return commands;
}
