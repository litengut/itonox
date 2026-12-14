import type { CompletionSource } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { StateEffect, type EditorState, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import {
  formatPropertyValue,
  propertyReference,
  type PropertySource,
} from "@itonox/interactive/properties";

/**
 * `{{name}}` property references in Markdown: shown as their current value in
 * Live mode (the reference itself while the cursor is on it), completed after
 * `{{`, and kept up to date when the property changes.
 */

const changed = StateEffect.define<null>();

/** Whether `pos` is inside code, where `{{…}}` is just text. */
export function inCode(state: EditorState, pos: number) {
  for (
    let node = syntaxTree(state).resolveInner(pos, -1);
    node.parent;
    node = node.parent
  )
    if (/^(FencedCode|CodeBlock|InlineCode|CodeText)$/.test(node.name))
      return true;
  return false;
}

class PropertyValue extends WidgetType {
  constructor(
    readonly name: string,
    readonly text: string,
    readonly known: boolean,
  ) {
    super();
  }
  eq(other: PropertyValue) {
    return (
      other.name === this.name &&
      other.text === this.text &&
      other.known === this.known
    );
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.known
      ? "md-prop rounded-sm bg-accent-soft px-1 text-accent"
      : "md-prop rounded-sm px-1 text-danger underline decoration-dotted";
    span.dataset.prop = this.name;
    span.textContent = this.known ? this.text || "—" : `{{${this.name}}}`;
    span.title = this.known
      ? `{{${this.name}}}: the note's ${this.name} property`
      : `This note has no property named ${this.name}`;
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

function decorate(view: EditorView, properties: PropertySource) {
  const { state } = view;
  const ranges: Range<Decoration>[] = [];
  const selection = state.selection.main;
  for (const { from, to } of view.visibleRanges) {
    const text = state.sliceDoc(from, to);
    for (const match of text.matchAll(propertyReference)) {
      const start = from + match.index!;
      const end = start + match[0].length;
      if (inCode(state, start + 2)) continue;
      if (view.hasFocus && selection.from <= end && selection.to >= start)
        continue;
      const def = properties.resolve(match[1]);
      ranges.push(
        Decoration.replace({
          widget: new PropertyValue(
            match[1],
            def ? formatPropertyValue(properties.get(def.id), def) : "",
            !!def,
          ),
        }).range(start, end),
      );
    }
  }
  return Decoration.set(ranges, true);
}

/** Live mode: references read as their values. */
export function propertyValues(properties: PropertySource) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      unsubscribe: () => void;
      constructor(view: EditorView) {
        this.decorations = decorate(view, properties);
        this.unsubscribe = properties.subscribe(() =>
          queueMicrotask(() => view.dispatch({ effects: changed.of(null) })),
        );
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.viewportChanged ||
          update.transactions.some((tr) =>
            tr.effects.some((e) => e.is(changed)),
          )
        )
          this.decorations = decorate(update.view, properties);
      }
      destroy() {
        this.unsubscribe();
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

/** Completes property names after `{{`, outside code. */
export function propertyCompletions(
  properties: PropertySource,
): CompletionSource {
  return (context) => {
    const match = context.matchBefore(/\{\{\s*[\w.-]*$/);
    if (!match || inCode(context.state, context.pos)) return null;
    const typed = /[\w.-]*$/.exec(match.text)![0];
    return {
      from: context.pos - typed.length,
      validFor: /^[\w.-]*$/,
      options: properties.list().map((def) => ({
        label: def.name,
        detail: formatPropertyValue(properties.get(def.id), def) || def.type,
        info: def.description,
        type: "property",
        apply(view: EditorView, _: unknown, from: number, to: number) {
          const closing = /^\s*\}{0,2}/.exec(
            view.state.sliceDoc(to, to + 4),
          )![0];
          const insert = def.name + "}}";
          view.dispatch({
            changes: { from, to: to + closing.length, insert },
            selection: { anchor: from + insert.length },
            userEvent: "input.complete",
          });
        },
      })),
    };
  };
}
