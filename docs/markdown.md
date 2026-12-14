# Markdown editor

Open **New Markdown note** and use the top toolbar to change the paragraph style, format a selection, insert a link, create a list or quote, and add code, a table, a divider or a Solid block. Undo, redo and **Find and replace** are also available there. For narrow windows, open **More Markdown tools**.

## Choose a view

| Mode | What to expect |
| --- | --- |
| **Live** | Edit in place. Formatting markers appear around the text you are editing. Fold heading sections with the chevron. Interactive blocks stay usable. |
| **Source** | Edit literal Markdown, including code fences, component tokens and property references. Use this for pasting examples or repairing syntax. |
| **Preview** | Read the rendered document. Follow links and use interactive controls. Switch back to edit text. |

Use **Preview Markdown** or **Edit Markdown** to switch between editing and reading. A rendered control can still change its data in Preview.

## Write and navigate

- Type `/` at the start of a line for headings, lists, quotes, code, a divider, a table or a Solid block. Choose a suggestion and press Tab to accept it.
- Select text and apply **bold**, *italic*, `~~strikethrough~~`, `==highlight==` or inline code. Use fenced code for multiline examples.
- Type `[[` for matching note titles. `[[Project plan|the plan]]` displays “the plan”. In Live mode, hold ⌘ or Ctrl while clicking a link. In Preview, click it directly. Matching uses the title and ignores case. If two titles match, the first match wins. Update links after renaming a target.
- Write `[site](https://example.com)` for a web link. Preview sanitizes HTML and displays image alt text in place of images.
- Type `- [ ]` followed by a space for a task. Toggle the checkbox or use ⌘Enter / Ctrl+Enter on that line. Enter continues a list, and an empty item lets you end it.

## Show live data in prose

Try this in Source mode after adding a Status property.

```markdown
# {{title}}

Current status: {{status}}

- [ ] Read [[Project plan]]
- [ ] Send feedback

| Decision | Owner |
| --- | --- |
| Pick a date | Sam |
```

Type `{{` to choose a property. A known empty value displays a dash. An unknown reference stays visible so you can correct its key. Inline code and ordinary fenced code keep the braces literal. Values come from the note's [Properties panel](properties.md). A YAML header in the body does not define them.

To edit a running [Solid block](solid-blocks.md), use **Edit** or ⌘-click / Ctrl-click. An ordinary click operates the control. For reusable content, see [Templates](templates.md) and [Component library](component-library.md). See [Shortcuts](shortcuts.md) for formatting keys.
