# Unified queries

Proposed implementation plan

The sidebar and Cmd+K should show the same notes in the same order for the same query. Cmd+K adds commands and contextual actions. Users can save any content search as a live **Query** in the current space.

## From search to a saved Query

1. Type `neural networks` in the sidebar or Cmd+K. Search titles, note contents and canvas elements immediately. Add local semantic matches as they arrive.
2. Add `#university` to restrict the search. The tag takes its own color while the phrase stays purple. Focus either segment to see its classification.
3. Pick **Group by → Subject** and **Sort by → Modified**. The input gains `group:subject sort:modified`. Editing the text updates the controls too.
4. Choose **Save query**, name it **University research**, and save it in the current space. Reopening it from **Queries** runs the expression against the current library.
5. Refine the query by adding a second tag and excluding archived notes. Preview the results, then update the saved definition or save a separate copy.

### Resulting expression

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

## Query reference

| Expression | Behavior |
| --- | --- |
| `machine learning` | Search for the whole concept using local embeddings and lexical matching. |
| `#work !#archived` | Require the work tag and exclude archived notes. No embedding request is needed. |
| `priority >= 3 && status != "on hold"` | Compare typed property values. Quoted values remain part of the filter. |
| `modified:today has:deadline` | Combine a relative date with a property existence check. |
| `kind:canvas circuit diagrams` | Find matching canvases and retain the best matching element when available. |
| `sort:priority:desc sort:modified:desc` | Sort by priority, breaking ties by most recently edited. |
| `group:project group:status` | Nest status groups inside projects. |
| `sort:opened limit:10` | Show the ten most recently opened notes. |
| `> export` | Search available commands in Cmd+K only. |

Property examples assume the named properties are registered. Suggest available fields, operators and values at the cursor. A sentence such as `show notes from yesterday` remains a semantic phrase. To enforce a date constraint, enter `modified:yesterday`.

## Sidebar and Cmd+K

Both surfaces use the same content results, snippets, groups and sort order. Keep the selected note stable by ID when delayed semantic matches change the ranking.

| Interaction | Sidebar | Cmd+K |
| --- | --- | --- |
| Empty input | Keep the space's Queries available alongside recent notes. | Show the same recent notes plus available commands. |
| Search | Update the inline results as the user types. | Show the same results with separate command and action sections. |
| Select a result | Open the note or matching canvas element. | Offer the same navigation plus actions for the selected item, such as opening in a new tab or copying a link. |
| Save | Save a new Query or update an existing one. | Save the content expression or send it to the sidebar for further editing. |

Use the command registry to check visibility and availability. Keep command labels and action metadata out of the embedding input. Opening the palette creates a temporary draft so cancelling never overwrites a sidebar search.

## How a saved Query runs

Store the expression as the source of truth for filters, search text, grouping, sorting and limits. Keep presentation preferences separately. For example, a saved record could look like this.

```json
{
  "id": "q-university-research",
  "name": "University research",
  "syntaxVersion": 2,
  "expression": "(#university || #research) && !#archived neural networks group:subject sort:modified"
}
```

The version number is illustrative. Store neither result IDs nor embedding vectors in this record. A new matching note should appear without editing the Query. Renaming or deleting the Query leaves the notes intact.

```text
Expression → parse and classify → evaluate structured filters
                                        │
                         ┌──────────────┴───────────────┐
                     Free text                      Filters only
                         │                              │
              Lexical + local semantic                  │
                 merge by note ID                       │
                         └──────────────┬───────────────┘
                                        ↓
                        Sort → limit unique notes → group
                                        ↓
                         Sidebar and Cmd+K content results
```

When a query contains text, determine relevance before applying an explicit sort. For example, `neural networks sort:modified` orders relevant matches by edit time. It should never include unrelated notes simply because they were edited recently.

## Architecture and dependency direction

**Layer 3 owns the entire parser.** The current [command registry](../../packages/itonox-core/src/commands/registry.ts) already accepts a predicate. The [command service](../../packages/itonox-store/src/commandService.ts) supplies it by reading live context keys.

| Layer | Responsibility |
| --- | --- |
| 1 · `@itonox/core` | Keep command, menu and keybinding declarations such as `when?: string`, the context-key registry, and the `holds` callback contract. Core never imports query. |
| 3 · `@itonox/query` | Own tokenization, source ranges, precedence, expression trees, diagnostics, command evaluation, note filtering, ranking, sorting, grouping and saved query definitions. Export a pure `@itonox/query/when` entry point that works before extensions activate. |
| 4 · Feature UI | Sidebar and palette consume the same search session API and token classifications. Move palette UI out of the store as part of this integration. |
| 5 · `@itonox/store` | Resolve context keys, implement `holds` and manage application state. Accept the evaluator as a dependency so the store can stay independent of feature packages. |
| 6 · App shell | Supply `evaluateWhen` when constructing the store. Connect the local embedding provider through the desktop bridge. |

Move [the existing evaluator](../../packages/itonox-core/src/commands/when.ts) and its parser tests to query. Remove the old core exports and update consumers together. Avoid re-exporting query from core, which would create a dependency cycle. The reader type `(key: string) => unknown` can stay in core as a shared callback signature or be inferred at the injection point. It contains no parsing logic.

For a command with `when: "activeNoteKind == canvas && !readOnly"`, the store passes the condition and a live context reader to the evaluator. Cache the syntax tree and read the current values each time. This lets a tab change affect command availability immediately, even before the semantic index loads. The [parser migration checklist](when-parser.md) covers the package move in more detail.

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
