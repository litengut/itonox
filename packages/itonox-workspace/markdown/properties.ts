import type { CompletionSource } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { createEffect, createRoot } from "solid-js";
import type { EditorState, Range } from "@codemirror/state";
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

// CodeMirror can reuse the DOM with an equivalent widget instance.
const cleanups = new WeakMap<HTMLElement, () => void>();
class PropertyValue extends WidgetType {
  constructor(readonly name: string, readonly properties: PropertySource) {
    super();
  }
  eq(other: PropertyValue) {
    return other.name === this.name && other.properties === this.properties;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "md-prop rounded-sm px-1";
    span.dataset.prop = this.name;
    // Keep the widget mounted. Property changes never need an editor transaction.
    cleanups.set(
      span,
      createRoot((dispose) => {
        createEffect(
          () => {
            const def = this.properties.resolve(this.name);
            return def
              ? formatPropertyValue(this.properties.get(def.id), def)
              : undefined;
          },
          (text) => {
            const known = text !== undefined;
            span.classList.toggle("bg-accent-soft", known);
            span.classList.toggle("text-accent", known);
            span.classList.toggle("text-danger", !known);
            span.classList.toggle("underline", !known);
            span.textContent = known ? text || "—" : `{{${this.name}}}`;
            span.title = known
              ? `{{${this.name}}}: the note's ${this.name} property`
              : `This note has no property named ${this.name}`;
            view.requestMeasure();
          },
        );
        return dispose;
      }),
    );
    return span;
  }
  destroy(dom: HTMLElement) {
    cleanups.get(dom)?.();
    cleanups.delete(dom);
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
      ranges.push(
        Decoration.replace({
          widget: new PropertyValue(match[1], properties),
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
      constructor(view: EditorView) {
        this.decorations = decorate(view, properties);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.viewportChanged
        )
          this.decorations = decorate(update.view, properties);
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
