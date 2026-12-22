import {
  ArrowDownToLine,
  Blocks,
  Command as CommandIcon,
  LayoutGrid,
  Moon,
  PenLine,
  Sun,
} from "lucide";
import { defineExtension, points } from "@nox/core/extensions";
import { stringArg, type CommandSpec } from "@nox/core/commands";
import { isKind, noteTitle } from "@nox/core/notes";
import "./augment";
import { canvasKind } from "./kind";
import { canvasProperties } from "./properties";

const tools = [
  { title: "Selection tool", type: "selection" },
  { title: "Text tool", type: "text" },
  { title: "Rectangle tool", type: "rectangle" },
  { title: "Arrow tool", type: "arrow" },
  { title: "Freehand tool", type: "freedraw" },
  { title: "Eraser tool", type: "eraser" },
] as const;

/** The canvas: its context key, commands and keys. */
export const canvasExtension = defineExtension({
  id: "canvas",
  name: "Canvas",
  locked: true,
  activate(ext) {
    const { notes } = ext.services;
    const canvas = () => ext.services.canvas;
    const api = () => canvas()?.api() ?? null;
    const onCanvas = "activeNoteKind == canvas";

    ext.contribute(points.noteKinds, canvasKind);

    // Excalidraw keeps its own keys (⌘[ and ⌘] reorder) while it has focus.
    ext.contribute(points.contextKeys, {
      key: "canvasFocused",
      value: () =>
        document.activeElement instanceof Element &&
        !!document.activeElement.closest(".excalidraw"),
    });

    for (const property of canvasProperties) ext.contribute(points.properties, property);

    const commands: CommandSpec[] = [
      {
        id: "canvas.toggleTheme",
        category: "Settings and sync",
        get title() {
          return canvas()?.appearance() === "dark"
            ? "Switch canvas to light theme"
            : "Switch canvas to dark theme";
        },
        get icon() {
          return canvas()?.appearance() === "dark" ? Sun : Moon;
        },
        run: () => canvas()?.toggleTheme(),
      },
      {
        id: "canvas.embedInteractive",
        category: "Canvas",
        title: "Embed interactive note",
        icon: Blocks,
        when: onCanvas,
        choices: () =>
          notes
            .all()
            .filter((item) => isKind(item, "interactive"))
            .map((item) => ({ title: noteTitle(item) || "Untitled", args: { id: item.id }, icon: Blocks })),
        run: async (args) => {
          const { insertInteractiveEmbed } = await import("@nox/interactive/renderer/insertEmbed");
          const current = api();
          if (current) insertInteractiveEmbed(current, stringArg(args, "id"));
        },
      },
      {
        id: "canvas.tool",
        category: "Canvas",
        title: "Canvas tool",
        icon: PenLine,
        when: onCanvas,
        choices: () => tools.map(({ title, type }) => ({ title, args: { type }, icon: PenLine })),
        run: (args) => {
          const type = stringArg(args, "type");
          const tool = tools.find((item) => item.type === type);
          if (tool) api()?.setActiveTool({ type: tool.type });
        },
      },
      {
        id: "canvas.excalidrawCommands",
        category: "Canvas",
        title: "Excalidraw commands",
        icon: CommandIcon,
        when: onCanvas,
        run: () =>
          requestAnimationFrame(() =>
            api()?.updateScene({ appState: { openDialog: { name: "commandPalette" } } }),
          ),
      },
      {
        id: "canvas.undo",
        category: "Canvas",
        title: "Undo canvas edit",
        icon: PenLine,
        when: onCanvas,
        run: () => api()?.history.undo(),
      },
      {
        id: "canvas.redo",
        category: "Canvas",
        title: "Redo canvas edit",
        icon: PenLine,
        when: onCanvas,
        run: () => api()?.history.redo(),
      },
      {
        id: "canvas.exportSvg",
        category: "Canvas",
        title: "Export canvas as SVG",
        icon: ArrowDownToLine,
        when: onCanvas,
        run: () => void canvas()?.exportNote(true),
      },
      {
        id: "canvas.fit",
        category: "Canvas",
        title: "Fit canvas to content",
        icon: LayoutGrid,
        when: onCanvas,
        run: () => api()?.scrollToContent(undefined, { fitToViewport: true, animate: true }),
      },
    ];
    for (const command of commands) ext.contribute(points.commands, command);
    ext.contribute(points.keybindings, { key: "Alt+Shift+D", command: "canvas.toggleTheme" });
  },
});
