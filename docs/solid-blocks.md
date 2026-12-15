# Solid blocks in Markdown

Use a block for an interactive section in an otherwise ordinary note. To reuse a single control inside a sentence, insert an [inline library component](component-library.md). For a view that fills the entire note, create an [interactive note](interactive-notes.md).

## Add a block

Type `/solid` at the start of a line and select **Solid block**, or use the formatting toolbar. On narrow windows check **More Markdown tools**. In Source mode you can also paste this entire fenced block.

```solid id="reading-count"
const [pages, setPages] = itonox.useProperty("pages");
<Kit.Button onClick={() => setPages(n => (n ?? 0) + 1)}>
  Pages read: {pages() ?? 0}
</Kit.Button>
```

Add `Pages: {{pages}}` in the paragraph below it. On the first click the button sets a number property, creating it if needed. Subsequent clicks update the button, the paragraph and the Properties panel together. If your library already has a Pages property, check that its type is number first.

## Edit, run and recover

- In Live mode, click the output to operate it. Use **Edit** or ⌘-click / Ctrl-click to reveal its code. Move the cursor outside the block to hide the code. Source shows the literal text.
- Use **Run** or ⌘Enter / Ctrl+Enter in the code to run an edit. If a review prompt appears, inspect the block and its dependencies before choosing **Run this code**. Markdown blocks written by the assistant or received through sync can require review. Approvals are local to the device.
- **Reload** runs the block again. **Copy** copies the source. **More** offers **Duplicate block**, **Reset saved state**, **Component library** and **Delete block**. Reset clears the block's local widget state and the properties its `itonox.useSyncedState` calls saved. Note properties are separate.
- A compile error can point to the block or a shared component. Use **Edit code** or **Open component** accordingly. Check the component name, props, missing closing tags and imports. If the code compiled but failed during execution, read the runtime error and reload after correcting it.

## Source and state

Use a top-level fence with language `solid`. A `jsx` fence displays code as an example. End a block with JSX or an explicit return. Keep imports out and use the [built-in globals](interactive-sdk.md). The editor suggests components after `<`, props inside a component tag, property names and methods for `itonox.useProperty` pairs.

Choose a unique, stable ID like `reading-count` for each block. Avoid `@`, which Nox reserves for generated identities. Blocks without IDs use their position, so moving one can change its state association. Duplication assigns a fresh ID.

| Need | Use |
| --- | --- |
| Transient UI state in this render | `createSignal` |
| A temporary change visible in this block | [Property previews](property-previews.md) |
| A note value available to search, templates and other blocks | `itonox.useProperty` |
| A per-device preference for this block | `itonox.useLocalState` |
| A saved block setting that travels with the note | `itonox.useSyncedState` (a property named `state/<block id>/<key>`) |

Blocks run in separate sandbox frames. They can update the containing note's properties. They do not have the general `notes:write` permission for creating or updating other notes.
