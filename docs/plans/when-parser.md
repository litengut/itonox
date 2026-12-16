# Where the `when` parser belongs

**Proposed decision.** Move the complete `when` parser and evaluator to layer 3, in `@itonox/query`. Layer 1 needs only the contracts that let extensions declare conditions and callers check them.

## What stays in layer 1?

| Contract in `@itonox/core` | Why it belongs there |
| --- | --- |
| `when?: string` on commands, menu items and keybindings | Extensions need a common way to declare a condition. |
| Context-key registry | Extensions contribute named values that can change while the app runs. |
| `CommandService.holds(when?: string): boolean` | Callers need an immediate answer about whether a condition holds. |
| `ContextReader = (key: string) => unknown` | The store and evaluator share this small type. Keeping it in core is convenient, but the parser does not require it to live there. |

The [core registry](../../packages/itonox-core/src/commands/registry.ts) already accepts a callback to check conditions. It can pass the expression through unchanged. Tokenization, operator precedence, syntax trees, caching and evaluation all belong in query.

## How a command gets evaluated

Consider a command with `when: "activeNoteKind == canvas && !readOnly"`.

1. **Layer 6 · App shell** imports the pure evaluator from `@itonox/query/when` and passes it to the store during startup.
2. **Layer 5 · Store** supplies a reader for live context keys. Its [command service](../../packages/itonox-store/src/commandService.ts) exposes `holds` through the core interface.
3. **Layer 3 · Query** parses the expression and reads the current values of `activeNoteKind` and `readOnly`. It can reuse a cached syntax tree, but must read the values on every evaluation.
4. The command registry uses the Boolean result. Changing the active note can change the result without reparsing the expression.

Passing the evaluator in at startup keeps core independent of query and lets the store use the evaluator without importing a feature package. Command checks must work before extensions activate and while the semantic index is unavailable.

## One grammar, two meanings

Both modes share parentheses, negation, comparisons and Boolean precedence. The caller chooses the mode explicitly.

| Input | Command condition | Note query |
| --- | --- | --- |
| `priority >= 3` | Read a context key named `priority`. | Filter by the registered note property. |
| `neural networks` | Malformed condition, returns false. | Highlight the phrase as free text and run local semantic and lexical search. |
| `priority >=` | Malformed condition, returns false. | Mark the missing value and prevent saving until corrected. |
| Empty input | An omitted condition passes. | Show recent notes. |

Only note queries interpret tags, sorting, grouping and free text. Command checks always run synchronously and never invoke embeddings or an LLM.

## Migration checklist

- [ ] Move the [current evaluator](../../packages/itonox-core/src/commands/when.ts) and its parser tests to query. Keep the new entry point independent of extension registration and model loading.
- [ ] Inject the evaluator when constructing the store. Replace existing imports and remove core's evaluator exports in the same change. Re-exporting from core would create a circular dependency.
- [ ] Keep registry tests in core using a supplied predicate. Verify live context changes, malformed conditions, shortcuts and menu visibility through the command service.
- [ ] Confirm the sidebar and Cmd+K classify the same input identically using the [unified query plan](unified-queries.md).
