import {
  acceptCompletion,
  autocompletion,
  type Completion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redoDepth,
  undoDepth,
} from "@codemirror/commands";
import {
  javascriptLanguage,
  jsxLanguage,
  tsxLanguage,
  typescriptLanguage,
} from "@codemirror/lang-javascript";
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
  markdown,
} from "@codemirror/lang-markdown";
import {
  foldGutter,
  foldKeymap,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorState,
  Transaction,
  type Extension,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  placeholder,
  type KeyBinding,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { GFM } from "@lezer/markdown";
import { isKind, type Note } from "@itonox/core/notes";
import { withProp } from "@itonox/core/properties";
import "../augment";
import { activeFormats, formats, shortcuts, toggleTask } from "./format";
import { focusTracking, livePreview } from "./live";
import { completions, noteSyntax, type LinkTarget } from "./syntax";

// Keep other property values intact, including concurrent edits.
export function withMarkdown(note: Note, markdown: string): Note {
  if (!isKind(note, "markdown") || note.text === markdown) return note;
  return withProp({ ...note, text: markdown }, "modified", Date.now());
}

function toolbarState(state: EditorState) {
  return {
    active: activeFormats(state),
    undo: undoDepth(state) > 0,
    redo: redoDepth(state) > 0,
  };
}
export type ToolbarState = ReturnType<typeof toolbarState>;

const colors = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.keyword, tags.bool, tags.number, tags.atom],
      color: "var(--accent)",
    },
    {
      tag: tags.string,
      color: "color-mix(in oklch, var(--success), var(--surface-fg) 30%)",
    },
    {
      tag: [tags.comment, tags.meta, tags.processingInstruction],
      color: "var(--surface-muted)",
    },
  ]),
);

const sourceColors = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.heading, tags.link], color: "var(--accent)" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
  ]),
);

export function createEditor(
  parent: HTMLElement,
  options: {
    text: string;
    source: boolean;
    notes: () => readonly LinkTarget[];
    openNote: (title: string) => void;
    save: (markdown: string) => void;
    toolbar: (state: ToolbarState) => void;
    /** Extra extensions for every mode, and for Live and Source only. */
    extensions?: Extension;
    live?: Extension;
    sourceMode?: Extension;
    /** Key bindings that take precedence over the editor's own. */
    keys?: readonly KeyBinding[];
    /** More completion sources, and more `/` commands. */
    completions?: readonly CompletionSource[];
    slash?: () => readonly Completion[];
  },
) {
  const mode = new Compartment();
  const live = [livePreview(options.openNote), options.live ?? []];
  const sourceMode = [sourceColors, options.sourceMode ?? []];
  let source = options.source;
  let text = options.text;
  let newline = text.includes("\r\n") ? "\r\n" : "\n";
  const view = new EditorView({
    parent,
    doc: text,
    extensions: [
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        "aria-label": "Markdown editor",
        spellcheck: "true",
      }),
      placeholder("Start writing, or type / for commands…"),
      history(),
      foldGutter(),
      markdown({
        extensions: [GFM, noteSyntax],
        addKeymap: false,
        completeHTMLTags: false,
        codeLanguages: (name) =>
          /^(js|javascript)$/i.test(name)
            ? javascriptLanguage
            : /^(ts|typescript)$/i.test(name)
            ? typescriptLanguage
            : /^(solid|jsx)\b/i.test(name)
            ? jsxLanguage
            : /^tsx\b/i.test(name)
            ? tsxLanguage
            : null,
      }),
      colors,
      focusTracking,
      options.extensions ?? [],
      mode.of(source ? sourceMode : live),
      autocompletion({
        icons: false,
        override: [
          completions(options.notes, options.slash),
          ...(options.completions ?? []),
        ],
        activateOnTypingDelay: 70,
      }),
      search({ top: true }),
      keymap.of([
        ...(options.keys ?? []),
        { key: "Mod-Enter", run: toggleTask },
        ...Object.entries(shortcuts).map(([name, shortcut]) => ({
          key: "Mod-" + shortcut.toLowerCase().replace("+", "-"),
          run: formats[name as keyof typeof formats],
        })),
        { key: "Tab", run: acceptCompletion },
        {
          key: "Enter",
          run: insertNewlineContinueMarkupCommand({ nonTightLists: false }),
        },
        { key: "Backspace", run: deleteMarkupBackward },
        indentWithTab,
        ...foldKeymap,
        ...historyKeymap,
        ...searchKeymap,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (
          update.docChanged &&
          !update.transactions.some((tr) => tr.annotation(Transaction.remote))
        ) {
          text = update.state.doc.sliceString(0, undefined, newline);
          options.save(text);
        }
        if (update.docChanged || update.selectionSet)
          options.toolbar(toolbarState(update.state));
      }),
    ],
  });
  view.scrollDOM.classList.add("rail-scroll");
  options.toolbar(toolbarState(view.state));

  return {
    view,
    setSource(next: boolean) {
      if (next === source) return;
      source = next;
      view.dispatch({
        effects: mode.reconfigure(source ? sourceMode : live),
      });
    },
    setText(next: string) {
      if (next === text) return;
      text = next;
      newline = text.includes("\r\n") ? "\r\n" : "\n";
      // Map the selection and undo history through external edits (agent, sync).
      const before = view.state.doc.toString();
      const after = next.replace(/\r\n?/g, "\n");
      if (before === after) return;
      let from = 0,
        end = before.length,
        nextEnd = after.length;
      while (from < end && before[from] === after[from]) from++;
      while (
        end > from &&
        nextEnd > from &&
        before[end - 1] === after[nextEnd - 1]
      ) {
        end--;
        nextEnd--;
      }
      view.dispatch({
        changes: { from, to: end, insert: after.slice(from, nextEnd) },
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
    },
  };
}
