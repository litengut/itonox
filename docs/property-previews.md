# Property previews in Solid blocks

Use a **preview** while someone is trying a value, then **commit** when they accept it. For a single action like a click, set the value directly. Both paths use the same note property.

This API works in Markdown `solid` blocks, reusable components and interactive notes. The examples below are complete Markdown blocks. Paste one into a note in Source mode, switch to Live, review the code and select **Run this code** if prompted.

## Hover to preview, click to save

Add `Rating: {{rating}}` outside this block. Move across the stars and watch the stars change while the Markdown stays put. Click a star to update both. Click the selected star again to clear the rating.

```solid id="rating-demo"
const [rating, setRating] = itonox.useProperty("rating");
<div onPointerLeave={setRating.cancel} onPointerCancel={setRating.cancel}>
  <Repeat count={5}>
    {i => (
      <button
        type="button"
        aria-label={`Rate ${i + 1} out of 5`}
        aria-pressed={rating.shared() === i + 1}
        onPointerEnter={() => setRating.preview(i + 1)}
        onClick={() => setRating(rating.shared() === i + 1 ? null : i + 1)}
      >
        {(rating() ?? 0) > i ? "★" : "☆"}
      </button>
    )}
  </Repeat>
</div>
```

Compare clicks with `rating.shared()`. During hover, `rating()` already contains the star under the pointer. Comparing against it would clear the rating on every click. Setting the clicked value directly also works for keyboard activation without a prior hover.

## Drag to preview, release to save

```solid id="progress-demo"
const [progress, setProgress] = itonox.useProperty("progress");
<label>
  Progress
  <input
    type="range" min="0" max="100"
    value={progress() ?? 0}
    onInput={event => setProgress.preview(event.currentTarget.valueAsNumber)}
    onChange={setProgress.commit}
    onPointerCancel={setProgress.cancel}
    onKeyDown={event => { if (event.key === "Escape") setProgress.cancel(); }}
  />
  {progress() ?? 0}% {progress.previewing() ? "(preview)" : ""}
</label>
```

The slider previews each input and publishes the last value on the native change event. A keyboard adjustment can fire change immediately. Escape discards a pending preview. It cannot undo a value already published.

## Signal reference

`const [rating, setRating] = itonox.useProperty("rating")` binds to the current note. Prefer the stable property key so a display name change keeps working. Each reader is a separate Solid signal.

| Call | Effect |
| --- | --- |
| `rating()` | Read the displayed value, including any preview. Equivalent to `properties.rating`. |
| `rating.shared()` | Read the latest shared value, including an optimistic write awaiting validation. |
| `rating.previewing()` | Check whether a preview is active, even when previewing a clear. |
| `setRating.preview(4)` | Show 4 only in this block or interactive view. No save or property creation. |
| `setRating.commit()` | Publish the current preview once. |
| `setRating.cancel()` | Discard the preview and show the latest shared value. |
| `setRating(4)` | Replace any preview and publish 4 immediately. |
| `setRating(null)` | Clear the note's value. The reader returns `undefined`. |

Both `setRating` and `setRating.preview` accept updater functions such as `n => (n ?? 0) + 1`. They use the displayed value, including earlier changes in the same Solid batch. You can call `commit()` immediately after `preview()`.

### Scope and persistence

- Components in the same block share a preview for a given property. Other blocks, canvas embeds, the Properties panel and Markdown references keep the shared value.
- If another block edits the property during a preview, `rating.shared()` updates. Cancel reveals that new value. Commit publishes your preview over it.
- Commit and cancel do nothing without a preview. Reloading the block discards previews.
- Publishing validates the value against the library definition. A first supported value can create a missing property. A rejected write rolls back and shows an error. Use a number property for each example above.

### Global API

For a dynamic key, use `properties[key]` to read and `setProperty.preview(key, value)`, `setProperty.commit(key)`, `setProperty.cancel(key)` or `setProperty(key, value)` to write. The global functions and signal pair share the same preview. The older `.soft()` spelling remains an alias for `.preview()`.
