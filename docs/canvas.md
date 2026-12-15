# Canvas, PDF and file exchange

Choose **New canvas** to open an Excalidraw drawing. Use the toolbar or the command palette for selection, text, rectangles, arrows, freehand drawing and erasing. **Excalidraw commands** exposes drawing actions. **Fit canvas to content** brings an offscreen drawing back into view. Use **Undo canvas edit** and **Redo canvas edit** to navigate changes.

## How the canvas differs from Excalidraw

Nox runs a modified Excalidraw. Most drawing works as usual, with these differences:

- **Saving and files.** Every edit saves to the note automatically. Excalidraw's open, save, export and theme menu items are hidden. Use **Import PDF, Markdown, or Excalidraw**, the export commands below and **Toggle canvas theme** instead. Mod+Alt+E opens Excalidraw's image export dialog. Mod+Shift+E collapses the sidebar instead.
- **Layout.** The canvas always uses the full desktop toolbar, whatever the window size. When the sidebar opens, closes or resizes, the drawing stays where it was on screen instead of shifting with the canvas edge.
- **Kept open.** Canvases stay loaded when you switch tabs or spaces. Zoom, selection and undo history are kept, and switching back is instant. Every space's active canvas, your pinned and open tabs, and at least the 12 most recently used canvases stay in memory. If a sync changes a canvas while it is hidden, the new version loads when you return to it.
- **Viewport.** After a reload, a canvas reopens where you left it. The first time a canvas opens, it scrolls to its content.
- **Embeds.** Only [interactive notes](interactive-notes.md) can be embedded. Web links such as videos are not accepted as embeds. Drag an interactive note's tab onto a canvas to embed it at that spot. Inside an embed, typing and scrolling go to the component, not to canvas shortcuts or zoom.
- **Dropped files.** Images and `.excalidraw` scenes are handled by Excalidraw. Other files go to the extension that imports them, such as the PDF extension, and land where you dropped them.
- **Read-only.** A canvas with the **Read-only** property opens in Excalidraw's view mode, and dropped tabs and files are ignored. OneNote view-mode pages arrive this way.
- **Text subtypes.** Text elements can render as Markdown or math (see below). They also render in SVG exports, including dark-themed ones.

## Text, math and interactive content

- Select a text element and choose **Render as Markdown** from its context menu for formatted text.
- Use the text properties panel for Excalimath. Choose TeX or AsciiMath. Standalone math takes an expression without surrounding delimiters. Mixed mode lets you write prose such as `Area is \(A = \pi r^2\)` with TeX.
- Use **Embed interactive note** for a live view backed by an [interactive note](interactive-notes.md). Keep important labels in ordinary drawing elements if you also need a static export.
- Ask the [assistant](assistant.md) to create a diagram, Mermaid flow, table or chart. Specify the data, where to put it and what to leave untouched. Review the drawing for overlap and clipped labels.

## Import

Use **Import PDF, Markdown, or Excalidraw**. Markdown creates a text note from the file body. An Excalidraw scene restores elements and embedded files on a new canvas. A JSON scene needs an elements array.

For PDF pages, enable the PDF extension. Open the destination canvas first, or start from All notes for a new one. Check the thumbnails, choose pages or a range, set **Columns** and optionally crop using PDF coordinates. Import the pages and draw annotations over them. Without a drop point, pages added to an existing drawing go to the right of its contents. Search can find extracted page text.

## Export

| Command | Result |
| --- | --- |
| **Export note** on Markdown | A `.md` file with literal source, including property references and Solid code |
| **Export note** on a canvas | An editable `.excalidraw` scene with its files |
| **Export canvas as SVG** | A vector image |
| **Export canvas as PDF** | A PDF with paper, scale or page-fit, alignment and margin controls |
| **Export canvas to OneNote** | A OneNote destination picker when the extension is available |

A file export does not capture the entire notebook. Preserve the [library](sync.md) for properties, reusable components, interactive source and chat history. If a PDF or OneNote option is absent, check Settings for the extension and confirm a canvas is active.
