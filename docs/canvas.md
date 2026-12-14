# Canvas, PDF and file exchange

Choose **New canvas** to open an Excalidraw drawing. Use the toolbar or the command palette for selection, text, rectangles, arrows, freehand drawing and erasing. **Excalidraw commands** exposes drawing actions. **Fit canvas to content** brings an offscreen drawing back into view. Use **Undo canvas edit** and **Redo canvas edit** to navigate changes.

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
