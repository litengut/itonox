# Component library

A library component is an interactive note marked as a component: its title is the component name and its source is the component. Use one when several notes need the same control or visualization. Editing its implementation updates every reference. A [template](templates.md) instead copies a starting layout into a new note. You can use both together.

## Make a progress bar

1. Open the command palette and select **Component library → New component**. Enter `ProgressBar` and a short description.
2. Select **Add prop**. Set its name to `value`, type to `number` and default expression to `0`.
3. Paste this into **Source** and select **Create**.

```jsx
export default function ProgressBar(props) {
  const percent = () => Math.min(100, Math.max(0, Number(props.value) || 0));
  return (
    <label class="inline-flex items-center gap-2">
      <progress max="100" value={percent()} />
      {percent()}%
    </label>
  );
}
```

Read `props.value` inside the reactive expression so the display follows changes. Prop metadata supplies completion hints and example source. Provide actual runtime defaults in the component. A string default in the editor is a JavaScript expression such as `"Ready"`, including the quotes.

## Insert an inline component or a block

- **In prose**, type `/solid` after a space and choose **Solid: ProgressBar**. The editor inserts one inline item. In Source, an inline example looks like `{{solid:meter <ProgressBar value={40} />}}`. Keep the self-closing component on one line. The ID distinguishes instances.
- **In a block**, use the component directly. Try the following with a numeric Progress property or the [slider example](property-previews.md) in the same note.

```solid id="progress-display"
<ProgressBar value={properties.progress} />
```

- **In an interactive note**, render the same JSX from its default export. No import is needed. If a component writes a property, it affects the note hosting that instance.

Live mode treats an inline item as a unit for selection and deletion. Copying an instance can assign a fresh ID so its own widget state stays independent. Two instances bound to the same property still share the committed value.

## Maintain the library

Names start with an uppercase letter, contain only letters and digits, and have a maximum length of 64. Use a unique name and avoid built-ins like `Kit`, `Show` or `Icon`. Components can use other library components.

Open **Component library**, select the item, inspect **Used in**, then **Save** an edit. Renaming changes the note's title and leaves old references in place. Update those references explicitly. Deleting a component can also break its uses. Follow **Open component** from a block error to fix the shared source.

A component is an ordinary interactive note, so it also appears in the sidebar and search, opens like any note, syncs with Git like any note, and is deleted like one. Its `node.json` holds `meta.component` (the marker, with the props) and `meta.description`. A Markdown export alone contains the reference, so another library needs the component note too.

Earlier versions stored components in `notes/components/<Name>/index.jsx` and `component.json`. Nox moves those folders into notes (IDs `component-<Name>`) the first time it loads the library. Approvals saved by versions that predate SHA-256 hashes are not honored, so such code asks for approval once more.
