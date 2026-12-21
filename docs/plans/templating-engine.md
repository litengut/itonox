# Templating engine

**Proposed design.** Grow today's `{{name}}` property references into a small, safe templating language. Put one parser and evaluator in `@itonox/query/template`, beside the [`when` parser](when-parser.md). The Markdown editor, preview, exports and new-note titles all use that one implementation.

## Where we start

| Today | Where |
| --- | --- |
| `{{name}}` is matched by a regex, `/\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/` | [`propertyReference`](../../packages/itonox-interactive/src/properties.ts) |
| Live mode replaces each match with a reactive widget showing the value | [`markdown/properties.ts`](../../packages/itonox-workspace/markdown/properties.ts) |
| Preview emits `<span data-prop>` and fills it in after rendering | [`markdown/syntax.ts`](../../packages/itonox-workspace/markdown/syntax.ts) |
| A template is a note with `template: true`. A copy gets the body and editable properties. | [`notes/templates.ts`](../../packages/itonox-core/src/notes/templates.ts), `createFromTemplate` in the store |

The key behavior to keep: **references stay in the source and read the current note's values.** A copy of a template never has its braces replaced. Every rule below follows from that.

## Principles

1. **The body is always live.** Expressions in the body re-evaluate whenever a value they read changes. They are never stamped into the text.
2. **Anything fixed at creation is a property.** "The date this meeting happened" is `created`, or a Date property the template sets. It is not text frozen into the body. This avoids a second, stamped evaluation mode.
3. **Values are text, never markup.** A property containing `**bold**` or `<script>` renders literally. Only the template's own source is Markdown.
4. **No code.** There are no JS expressions, assignments or user-defined functions. Filters are pure, synchronous functions from a registry. Interactive notes remain the place for code.
5. **Never throw while rendering.** Bad syntax or a missing property renders as a visible diagnostic in place, like the red underline unknown names get today.
6. **Existing notes keep working.** Every valid `{{name}}` today means the same thing afterwards.

## The language

### Expressions

```text
{{ title }}
{{ facilitator | default "Unassigned" }}
{{ due | date "EEE d MMM" }}
{{ tags | join " · " }}
{{ author.name }}               path into a JSON value
```

There is no operator for joining text, such as `+`. Write fixed text outside the braces: `Status: {{status}}`.

- **Names** resolve exactly like today: key, display name, then ID through `PropertySource.resolve`. If the whole dotted name is not a property, the engine splits on dots and reads a path into the value. `project.status` therefore still finds a property called `project.status` first.
- **Literals:** quoted strings, numbers, `true`, `false`, `null`.
- **Filters:** `value | name arg arg`, chained left to right. Arguments are literals or names.
- **Built-in names:** `now` and `today` (live, re-evaluate at midnight), `note` (`note.id`, `note.kind`, `note.created`…). Inside `#each`, `this` and `@index`.

The current built-in filters are listed below. Extensions add more with `registerTemplateFilter(name, fn)`.

| Filter | Example | Result |
| --- | --- | --- |
| `default x` | `{{owner \| default "—"}}` | `x` when the value is empty, null or missing |
| `date fmt` | `{{due \| date "d MMM"}}` | Formats Date properties. Relative forms are `"relative"` (in 3 days) and `"weekday"`. |
| `join sep` | `{{tags \| join ", "}}` | Joins lists. Without a filter, lists already join with `, ` as `formatPropertyValue` does. |
| `upper`, `lower`, `capitalize` | `{{status \| upper}}` | String case |
| `count` | `{{attendees \| count}}` | Length of a list or string |
| `first`, `last` | `{{tags \| first}}` | List items |
| `number fmt` | `{{budget \| number "0,0.00"}}` | Locale number formatting |
| `link` | `{{project \| link}}` | Renders a note reference as a clickable note link, the one filter allowed to emit a node rather than text |

### Blocks

Sections use the [`when` grammar](../../packages/itonox-query/src/when.ts) for conditions. Commands, queries and templates then share one comparison syntax.

```markdown
{{#if status == "Done"}}
✅ Closed on {{completed | date "d MMM"}}
{{#else if status == "Blocked"}}
⛔ Waiting on {{blocker | default "someone"}}
{{#else}}
Due {{due | date "relative"}}
{{/if}}

## Attendees
{{#each attendees}}
- {{this}}{{#if @index == 0}} (lead){{/if}}
{{/each}}
```

- A block's body is Markdown. Blocks expand on the **source** before the Markdown parse, so a list item or heading inside `#if` behaves normally.
- `#each` over a missing or non-list value renders nothing. Iteration is capped (default 500) with a diagnostic past the cap.
- Blocks are only recognized when the opening tag starts a line or sits inline in a paragraph. Code spans and fences are left untouched, as `inCode` does today.

### Escaping

`\{{` renders as literal `{{`. Code spans and fences never expand, which is the current behavior.

## Architecture

```text
@itonox/query/template          (layer 3, pure, no DOM, no Solid)
  parseTemplate(src)   → { ast, diagnostics }   cached by source string
  evaluate(expr, scope, filters) → unknown
  expandBlocks(ast, scope)       → { markdown, inlineRefs[] }  for preview and export
  renderText(ast, scope)         → string                      for titles, exports, AI
  dependencies(ast)              → Set<propertyId | "today" | "now">

@itonox/workspace/markdown      (consumer)
  Live mode:   decorations per expression and block tag, from parse ranges
  Preview:     expandBlocks → marked → fill inline refs
  Completion:  names after `{{`, filters after `|`, from the same parser state
```

`Scope` is a thin adapter over the existing `PropertySource`, with block locals layered on top.

```ts
interface Scope {
  /** Value for a name, or MISSING. Reactive when read inside a Solid scope. */
  get(name: string): unknown;
  /** A child scope for #each: this, @index. */
  with(locals: Record<string, unknown>): Scope;
}
```

The AST carries source ranges on every node, as `WhenNode` does. Those ranges drive diagnostics, syntax highlighting and the "show source while the cursor is inside" behavior in Live mode.

### Reactivity

Live mode keeps today's model of one Solid effect per inline widget, so a property change needs no editor transaction. Blocks differ because their output changes the document's structure:

- **Live mode** never hides source. Block tags render as small chips (`if status == "Done"`). A false branch is dimmed with a toggle to fold it. The user is editing the template, so all branches stay reachable.
- **Preview** re-runs `expandBlocks` when any id in `dependencies(ast)` changes. Inline values update in place, as they do now.

### Where else it runs

| Surface | Behavior |
| --- | --- |
| Markdown Live and Preview | As above |
| Canvas text elements | Phase 3: the same inline expressions in text elements, rendered at draw time |
| Interactive notes | Unchanged. `itonox.useProperty` stays the API. Add `itonox.renderTemplate(src)` for widgets that want the syntax. |
| **New note title pattern** | A template's optional *Title pattern* property, e.g. `Meeting {{today \| date "d MMM"}}`, is rendered **once** at creation into the title. This is the single stamped use, and it writes a property, consistent with principle 2. |
| Export and publishing | Export Markdown or HTML with values rendered. A *Keep references* option leaves braces for round-tripping. |
| Assistant context | The assistant receives rendered text plus the source, so it can answer about the values and edit the template safely. |

## Migration

1. Replace the `propertyReference` regex and the marked `propertyRef` tokenizer with calls into the parser. Bare `{{name}}` produces the same output. Add regression tests over the current reference shapes, including dotted and hyphenated names and padding spaces.
2. `{{name}}` with an unknown name keeps its current red-underline rendering. A new parse error gets the same styling with the message in the tooltip.
3. No stored data changes. The body text is the template, and nothing is rewritten on load.

## Phases

- [ ] **1 · Engine.** `@itonox/query/template`: tokenizer, parser with ranges, evaluator, built-in filters, filter registry, unit tests. No UI changes.
- [ ] **2 · Inline expressions.** Switch Live, Preview and completion to the engine. Add filter completion after `|` and diagnostics. Update [templates.md](../templates.md).
- [ ] **3 · Blocks.** `#if`, `#else`, `#each` in Preview and export, with Live mode chips and folding.
- [ ] **4 · Beyond Markdown.** Title patterns, export rendering, canvas text, `itonox.renderTemplate`, extension filters.

## Open questions

- **Prompts at creation.** Should *New note from template* ask for values (e.g. Facilitator) before creating the note? This fits principle 2 because answers are written to properties. It would need a per-property "ask when used" flag on the template.
- **Cross-note references.** Should `{{project.status}}` follow a note-reference property to read the linked note's values? This is powerful, but it makes dependencies span notes and needs cycle detection.
- **Inline `#if`.** Inline blocks are convenient but complicate Live mode chip layout. We could ship line-level blocks first.
- **Date format syntax.** The options are Unicode/`date-fns` tokens (`d MMM`) or named presets only (`short`, `long`, `relative`). Presets are friendlier, while tokens are more flexible.
