# Unified queries

Proposed implementation plan

The sidebar and Cmd+K should show the same notes in the same order for the same query. Cmd+K adds commands and contextual actions. Users can save any content search as a live **Query** in the current space.

## Example

```text
(#university || #research) && !#archived neural networks group:subject sort:modified
```

| Input | Highlight and meaning |
| --- | --- |
| `#university`, `#research`, `#archived` | Use each tag's color. Require either of the first two tags and exclude archived notes. |
| Parentheses, `&&`, `\|\|`, `!` | Muted punctuation marks the Boolean structure. |
| `neural networks` | Purple marks the phrase sent to local semantic and lexical search. |
| `group:subject` | Orange marks a grouping instruction. Show a section per subject. |
| `sort:modified` | Orange marks a sort instruction. Show the most recently edited notes first within each subject. |

Opening a note should never change its modified date. Saving this query as **University research** keeps the expression and updates membership as notes change.

## Architecture and dependency direction

**Layer 3 owns the entire parser.** See [what stays in layer 1](when-parser.md) for the command contracts and evaluation flow. The current [command registry](../../packages/itonox-core/src/commands/registry.ts) already accepts a predicate. The [command service](../../packages/itonox-store/src/commandService.ts) supplies it by reading live context keys.

| Layer | Responsibility |
| --- | --- |
| 1 · `@itonox/core` | Keep command, menu and keybinding declarations such as `when?: string`, the context-key registry, and the `holds` callback contract. Core never imports query. |
| 3 · `@itonox/query` | Own tokenization, source ranges, precedence, expression trees, diagnostics, command evaluation, note filtering, ranking, sorting, grouping and saved query definitions. Export a pure `@itonox/query/when` entry point that works before extensions activate. |
| 4 · Feature UI | Sidebar and palette consume the same search session API and token classifications. Move palette UI out of the store as part of this integration. |
| 5 · `@itonox/store` | Resolve context keys, implement `holds` and manage application state. Accept the evaluator as a dependency so the store can stay independent of feature packages. |
| 6 · App shell | Supply `evaluateWhen` when constructing the store. Connect the local embedding provider through the desktop bridge. |

Move [the existing evaluator](../../packages/itonox-core/src/commands/when.ts) and its parser tests to query. Remove the old core exports and update consumers together. Avoid re-exporting query from core, which would create a dependency cycle. The reader type `(key: string) => unknown` can stay in core as a shared callback signature or be inferred at the injection point. It contains no parsing logic.

### One grammar, two evaluation modes

- **Command conditions** resolve identifiers against context keys. Preserve existing behavior for empty conditions (true), malformed expressions (false), literals, comparisons, negation, parentheses and Boolean precedence. This path is synchronous and never invokes search.
- **Note queries** resolve explicit tags, registered properties and contributed operators. Support comparisons such as `priority >= 3`, quoted values, existing shorthand such as `modified:today`, and implicit AND between adjacent filters. Ordinary words form a single search phrase in source order, even when filters separate them. A bare word matching a tag name remains text until prefixed with `#`.
- **Scope** the free-text phrase and display modifiers to the whole query. In the first version, Boolean groups combine structured predicates only. Flag ambiguous input such as `#work || neural networks` and explain how to apply text to the whole filter. Never silently change OR into AND.
- **No AI translation.** A sentence stays searchable text. No LLM converts it into filters. Semantic retrieval needs no special operator.

## Implementation sequence

### 1. Parse once and explain the input

- [ ] Share the expression grammar between the two modes. Reuse the [property parser](../../packages/itonox-query/src/query.ts) and [contributed operators](../../packages/itonox-query/src/tagQuery.ts).
- [ ] Return the filter tree, free text, ordered modifiers, diagnostics and source ranges from one parse. Use those ranges for highlighting, autocomplete and editing in both inputs.
- [ ] Highlight property names in blue and values in green. Provide accessible text labels and explanations on focus or hover so color is optional.
- [ ] Underline incomplete expressions such as `priority >=` and unknown modifier targets such as `sort:modifed`. Offer corrections, keep the draft editable and prevent saving invalid input.

### 2. Run one local search pipeline

- [ ] Evaluate structured filters first. Pass eligible note IDs into semantic retrieval **before** selecting top matches. Skip embeddings entirely for filter-only queries.
- [ ] Show [lexical matches](../../packages/itonox-query/src/noteSearch.ts) immediately. Debounce semantic retrieval, ignore stale responses and merge by note ID. Keep the best matching canvas element for navigation.
- [ ] Port the prototype's weighted ranking, incremental chunk hashing and local vector cache. Index text first, then images and rendered handwriting. Keep derived vectors outside the synced library. Cache phrase embeddings by model version and text.
- [ ] When the model is missing or indexing is incomplete, show a status and keep lexical results usable. Refresh active queries when the index changes.

The prototype is uncommitted in the `worktree-semantic-search` checkout. Preserve its changes before porting. Inspect both `semantic.ts` files, `llamaRuntime.ts`, `src/app/semanticIndex.ts` and the bridge changes. The branch tip alone omits this work. Verify runtime installation and multimodal retrieval before treating them as supported.

### 3. Sort, group and limit

- [ ] Default to relevance for text, modified descending for filters alone, and recently opened for empty input. Support `sort:modified:asc`, `sort:created`, `sort:opened`, `sort:title` and sortable properties. Repeated sort keys break ties in written order. Keep missing values last.
- [ ] Apply `limit:20` to globally sorted unique notes before grouping. Preserve order within groups. Support `group:tag`, `group:kind`, registered properties, date buckets such as `group:modified:month`, and nested groups in written order.
- [ ] Show collapsible groups with counts and a missing-value group. A note may appear in multiple tag groups. Count it once in the overall total.
- [ ] Keep sort and group controls synchronized with the expression. Editing a control should preserve unrelated text and filters.

### 4. Connect both interfaces and save Queries

- [ ] Opening Cmd+K from the sidebar copies the current draft. Escape restores the sidebar unchanged. **Show in sidebar** transfers the edited expression explicitly.
- [ ] Add eligible commands and actions in separate palette sections. Reserve a leading `>` for command-only search. Keep `priority > 3` a comparison. Never save commands as queries.
- [ ] Use **Queries** and **Save query** throughout. Persist the name, stable ID, versioned expression and view preferences per space. Re-evaluate on note edits, index changes and relative date boundaries. Deleting a query leaves notes untouched.
- [ ] Preserve [existing saved queries](../../packages/itonox-query/src/savedQueries.ts) and custom extension queries. Interpret unversioned expressions with legacy rules until converted. Convert bare legacy tags to explicit tags and carry over grouping without duplicating it.

## Acceptance checks

- [ ] Existing command visibility, keyboard shortcuts and menu conditions work before the search index loads. Invalid conditions fail closed.
- [ ] The example produces identical classifications, groups, note IDs and ordering in the sidebar, Cmd+K and a reopened saved query.
- [ ] A relevant note survives filtering even when many stronger semantic matches exist outside the selected tags.
- [ ] Changing only the sort order reuses the phrase embedding. A slow response for an earlier phrase cannot replace current results.
- [ ] A legacy saved query for the tag `work` still finds tagged notes. A new search for `work` searches text. A new search for `#work` filters by tag.
