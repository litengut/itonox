import type { Completion, CompletionSource } from "@codemirror/autocomplete";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type Command,
} from "@codemirror/view";
import {
  findSolidFences,
  inlineComponent,
  newBlockId,
  solidFence,
  type SolidFence,
} from "@nox/interactive/blocks/fence";
import {
  componentList,
  componentsByName,
} from "@nox/interactive/components/library";
import type { PropertySource } from "@nox/interactive/properties";
import type { BlockError, BlockManager } from "./blockManager";
import { focused } from "./live";
import { mayHaveSolid } from "./solidScan";

function parseFences(state: EditorState, previous?: readonly SolidFence[]) {
  const text = state.doc.toString();
  const fences = mayHaveSolid(text) ? findSolidFences(text) : [];
  // No blocks before and none now: keep the list, so nothing derived from it reruns.
  return !fences.length && previous && !previous.length ? (previous as SolidFence[]) : fences;
}

/** The note's `solid` blocks, parsed again on every document change. */
export const fencesField = StateField.define<SolidFence[]>({
  create: (state) => parseFences(state),
  update: (fences, tr) => (tr.docChanged ? parseFences(tr.state, fences) : fences),
});

export const setBlockErrors =
  StateEffect.define<ReadonlyMap<string, BlockError>>();

const errorsField = StateField.define<ReadonlyMap<string, BlockError>>({
  create: () => new Map(),
  update(errors, tr) {
    for (const effect of tr.effects)
      if (effect.is(setBlockErrors)) errors = effect.value;
    return errors;
  },
});

/**
 * Opens a block's code in Live mode (the Edit button, Cmd/Ctrl-click, a new
 * block). Clicking or moving the cursor next to a block never opens it.
 */
export const openBlock = StateEffect.define<string | null>();

/** The block opened in Live mode; closes once the cursor leaves it. */
export const openBlockField = StateField.define<string | null>({
  create: () => null,
  update(open, tr) {
    for (const effect of tr.effects)
      if (effect.is(openBlock)) open = effect.value;
    if (open === null || !(tr.selection || tr.docChanged)) return open;
    const fence = tr.state.field(fencesField).find((item) => item.key === open);
    const { from, to } = tr.state.selection.main;
    return fence && from <= fence.to && to >= fence.from ? open : null;
  },
});

/**
 * The block being edited. Live: the one opened with `openBlock`. Source: the
 * one whose code holds the cursor, while the editor has focus.
 */
export function editingBlock(state: EditorState, live = true) {
  const fences = state.field(fencesField);
  if (live) {
    const open = state.field(openBlockField, false);
    return open ? fences.find((fence) => fence.key === open) : undefined;
  }
  if (!state.field(focused, false)) return undefined;
  const { from, to } = state.selection.main;
  return fences.find((fence) => from <= fence.to && to >= fence.from);
}

/** The block a position is in (fences included). */
export function blockAt(state: EditorState, pos: number) {
  return state
    .field(fencesField)
    .find((fence) => pos >= fence.from && pos <= fence.to);
}

export function blockByKey(state: EditorState, key: string) {
  return state.field(fencesField).find((fence) => fence.key === key);
}

/** The space a running block takes in the text; the block is drawn over it. */
class SlotWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly manager: BlockManager,
    readonly inline = false,
  ) {
    super();
  }
  eq(other: SlotWidget) {
    return (
      other.inline === this.inline &&
      other.key === this.key &&
      other.manager === this.manager
    );
  }
  toDOM() {
    const slot = document.createElement(this.inline ? "span" : "div");
    if (this.inline) {
      slot.style.cssText =
        "display:inline-block;vertical-align:middle;max-width:100%";
      slot.style.width = `${this.manager.widthOf(this.key)}px`;
    }
    slot.dataset.solidSlot = this.key;
    slot.className = "md-solid-slot";
    slot.style.height = `${this.manager.heightOf(this.key)}px`;
    return slot;
  }
  get estimatedHeight() {
    return this.manager.heightOf(this.key);
  }
}

class ErrorWidget extends WidgetType {
  constructor(readonly message: string) {
    super();
  }
  eq(other: ErrorWidget) {
    return other.message === this.message;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className =
      "md-solid-error mx-1 mb-1 whitespace-pre-wrap rounded-sm bg-danger-soft px-2 py-1 font-mono text-[12px] text-danger";
    box.setAttribute("role", "alert");
    box.textContent = this.message.split("\n")[0];
    box.title = this.message;
    return box;
  }
}

/**
 * Live: a block shows its output in place of its code, or its code with the
 * output below while the cursor is in it. Source: code only. Both show
 * compile errors under the line they point at, while the code shows.
 */
function blockDecorations(manager: BlockManager, live: boolean) {
  return EditorView.decorations.compute(
    [fencesField, errorsField, openBlockField, focused, "selection"],
    (state) => {
      const ranges: Range<Decoration>[] = [];
      const errors = state.field(errorsField);
      const editing = editingBlock(state, live);
      for (const fence of state.field(fencesField)) {
        if (live && fence !== editing) {
          ranges.push(
            Decoration.replace({
              widget: new SlotWidget(fence.key, manager, fence.inline),
              block: !fence.inline,
            }).range(fence.from, fence.to),
          );
          continue;
        }
        const error = errors.get(fence.key);
        const lineNumber =
          error?.line !== undefined
            ? fence.line + error.line - (fence.inline ? 1 : 0)
            : undefined;
        if (
          error &&
          lineNumber !== undefined &&
          lineNumber <= state.doc.lines &&
          (fence.inline ||
            state.doc.line(lineNumber).to <=
              Math.max(fence.codeTo, fence.codeFrom))
        ) {
          const line = state.doc.line(lineNumber);
          ranges.push(
            Decoration.line({
              class: "md-solid-error-line bg-danger-soft",
            }).range(line.from),
            Decoration.widget({
              widget: new ErrorWidget(error.message),
              block: true,
              side: 1,
            }).range(line.to),
          );
        }
        if (live)
          ranges.push(
            Decoration.widget({
              widget: new SlotWidget(fence.key, manager, fence.inline),
              block: !fence.inline,
              side: 1,
            }).range(fence.to),
          );
      }
      return Decoration.set(ranges, true);
    },
  );
}

/**
 * Keeps the running blocks over their slots as the editor changes, while
 * `active` (the editor is the visible surface).
 */
function blockLayout(
  manager: BlockManager,
  layer: HTMLElement,
  active: () => boolean,
) {
  return ViewPlugin.define((view) => {
    // Live recreates this plugin after Source. Reappending even to the same
    // parent would reload every iframe and discard its in-memory state.
    if (layer.parentElement !== view.scrollDOM)
      view.scrollDOM.appendChild(layer);
    const measure = {
      key: layer,
      read: () => null,
      write: () => {
        if (active()) manager.layout(view.contentDOM, layer);
      },
    };
    // Blocks mount once scrolled near: lay out again on scroll.
    const onScroll = () => view.requestMeasure(measure);
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    view.requestMeasure(measure);
    return {
      update: () => view.requestMeasure(measure),
      destroy: () => {
        view.scrollDOM.removeEventListener("scroll", onScroll);
        manager.hide(layer);
      },
    };
  });
}

/** Tells the manager about the blocks and which one is being edited. */
function blockSync(manager: BlockManager, live: boolean) {
  return ViewPlugin.define((view) => {
    const sync = (state: EditorState) => {
      const fences = state.field(fencesField);
      const editing = editingBlock(state, live)?.key;
      manager.sync(fences, editing);
      for (const fence of fences) {
        if (!fence.inline) continue;
        const selected =
          live &&
          editing !== fence.key &&
          state.selection.ranges.some(
            (range) => range.from <= fence.from && range.to >= fence.to,
          );
        const host = manager.hosts.get(fence.key);
        if (host) host.el.style.outline = selected ? "2px solid Highlight" : "";
      }
    };
    sync(view.state);
    return {
      update(update) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.startState.field(openBlockField) !==
            update.state.field(openBlockField)
        )
          sync(update.state);
      },
    };
  });
}

/** Copies need independent state. A cut leaves its id available for the move. */
const pasteComponents = EditorView.clipboardInputFilter.of((text, state) => {
  if (!text.includes("{{solid:")) return text;
  const taken = new Set(state.field(fencesField).map((fence) => fence.key));
  let result = "",
    start = 0;
  for (const fence of findSolidFences(text)) {
    if (!fence.inline || !fence.id) continue;
    let id = fence.id;
    if (taken.has(id)) {
      id = newBlockId(taken);
      result +=
        text.slice(start, fence.from) + inlineComponent(fence.source, id);
      start = fence.to;
    }
    taken.add(id);
  }
  return result + text.slice(start);
});

export function solidBlocks(
  manager: BlockManager,
  layer: HTMLElement,
  active: () => boolean,
) {
  return {
    /** For every mode. */
    base: [fencesField, errorsField, openBlockField],
    live: [
      blockDecorations(manager, true),
      pasteComponents,
      EditorView.atomicRanges.of(({ state }) => {
        const open = state.field(openBlockField);
        return Decoration.set(
          state
            .field(fencesField)
            .filter((fence) => fence.inline && fence.key !== open)
            .map((fence) => Decoration.replace({}).range(fence.from, fence.to)),
        );
      }),
      blockLayout(manager, layer, active),
      blockSync(manager, true),
    ],
    source: [blockDecorations(manager, false), blockSync(manager, false)],
  };
}

/** Cmd/Ctrl+Enter in a block runs its code. */
export function runBlockAtCursor(manager: BlockManager): Command {
  return (view) => {
    const fence = blockAt(view.state, view.state.selection.main.head);
    if (!fence) return false;
    manager.run(fence.key);
    return true;
  };
}

/**
 * Inserts a block at the cursor (on its own lines) with the cursor inside,
 * replacing `from`–`to` when given (the typed `/command`).
 */
export function insertSolidBlock(
  view: EditorView,
  source = "",
  range?: { from: number; to: number },
) {
  const { state } = view;
  const from = range?.from ?? state.selection.main.from;
  const to = range?.to ?? state.selection.main.to;
  const line = state.doc.lineAt(from);
  const atStart = !state.sliceDoc(line.from, from).trim();
  const atEnd = !state.sliceDoc(to, state.doc.lineAt(to).to).trim();
  const id = newBlockId(
    state.field(fencesField, false)?.map((fence) => fence.key),
  );
  const start = atStart ? line.from : from;
  const prefix = atStart ? "" : "\n\n";
  const suffix = atEnd ? "" : "\n\n";
  const opening = solidFence("", id).split("\n")[0] + "\n";
  const body = source ? source.replace(/\n?$/, "\n") : "\n";
  // The cursor goes at the end of the first code line.
  const cursor =
    start + prefix.length + opening.length + body.split("\n")[0].length;
  view.dispatch({
    changes: {
      from: start,
      to,
      insert: prefix + opening + body + "```" + suffix,
    },
    selection: EditorSelection.cursor(cursor),
    effects: openBlock.of(id),
    userEvent: "input.solid",
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export const insertSolidBlockCommand: Command = (view) =>
  insertSolidBlock(view);

/** Replace only the selected text or slash command, leaving prose intact. */
export function insertComponent(
  view: EditorView,
  source: string,
  range: { from: number; to: number } = view.state.selection.main,
) {
  const { from, to } = range;
  const id = newBlockId(
    view.state.field(fencesField).map((fence) => fence.key),
  );
  const insert = inlineComponent(source, id);
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + insert.length),
    userEvent: "input.complete",
    scrollIntoView: true,
  });
  view.focus();
}

/** Example use of a component, with its documented props. */
export function componentExample(name: string) {
  const props = componentsByName().get(name)?.meta.props ?? [];
  const attributes = props
    .filter((prop) => prop.name !== "children")
    .map((prop) => ` ${prop.name}={${prop.default ?? defaultFor(prop.type)}}`)
    .join("");
  return `<${name}${attributes} />`;
}

function defaultFor(type?: string) {
  if (type === "number") return "0";
  if (type === "boolean") return "true";
  if (type === "string") return '""';
  return "undefined";
}

/** `/solid` commands: an empty block, and one per library component. */
export function solidSlashCommands(): Completion[] {
  return [
    {
      label: "Solid block",
      detail: "JSX",
      type: "keyword",
      apply: (view, _, from, to) =>
        void insertSolidBlock(view, "", { from, to }),
    },
    ...componentList().map((component) => ({
      label: `Solid: ${component.name}`,
      detail: component.meta.description ?? "component",
      type: "class",
      apply: (view: EditorView, _: Completion, from: number, to: number) =>
        void insertComponent(view, componentExample(component.name), {
          from,
          to,
        }),
    })),
  ];
}

const propertyReaders: Completion[] = [
  {
    label: "shared",
    type: "method",
    detail: "()",
    info: "Read the note value, ignoring the local preview.",
  },
  {
    label: "previewing",
    type: "method",
    detail: "()",
    info: "Is there a local preview?",
  },
];

function propertyWriters(global: boolean): Completion[] {
  return [
    {
      label: "preview",
      type: "method",
      detail: global ? "(name, value)" : "(value)",
      info: "Show a value only in this block.",
    },
    {
      label: "commit",
      type: "method",
      detail: global ? "(name)" : "()",
      info: "Save the current preview to the note.",
    },
    {
      label: "cancel",
      type: "method",
      detail: global ? "(name)" : "()",
      info: "Discard the preview and show the latest shared value.",
    },
  ];
}

// Match the local names in a useProperty pair, without suggesting preview
// methods on ordinary Solid signals or unrelated objects.
function propertyMethods(before: string, receiver: string) {
  if (receiver === "setProperty") return propertyWriters(true);
  const pairs =
    /\b(?:const|let|var)\s*\[\s*([\w$]*)\s*,\s*([\w$]*)\s*\]\s*=\s*(?:nox|itonox)\.useProperty\s*\(/g;
  for (const [, get, set] of before.matchAll(pairs)) {
    if (get === receiver) return propertyReaders;
    if (set === receiver) return propertyWriters(false);
  }
}

/** Completions inside a block for note properties and library components. */
export function solidCompletions(properties: PropertySource): CompletionSource {
  return (context) => {
    const { state, pos } = context;
    const fence = state
      .field(fencesField, false)
      ?.find(
        (item) =>
          pos >= item.codeFrom && pos <= Math.max(item.codeTo, item.codeFrom),
      );
    if (!fence) return null;
    const before = state.sliceDoc(fence.codeFrom, pos);

    const member = /(?:^|[^\w$.])([\w$]+)\.([\w$]*)$/.exec(before);
    if (member && member[1] !== "properties") {
      const options = propertyMethods(before, member[1]);
      if (options)
        return { from: pos - member[2].length, validFor: /^[\w$]*$/, options };
    }

    const argument =
      /\b(?:(?:nox|itonox)\.useProperty|setProperty(?:\.(?:preview|soft|commit|cancel))?)\(\s*["']([\w$-]*)$/.exec(
        before,
      );
    const prefix = member?.[1] === "properties" ? member[2] : argument?.[1];
    if (prefix !== undefined)
      return {
        from: pos - prefix.length,
        validFor: argument ? /^[\w$-]*$/ : /^[\w$]*$/,
        options: properties.list().map((def) => ({
          label: def.name,
          detail: def.type,
          info: def.description,
          type: "property",
        })),
      };

    const tag = /<([A-Z][\w]*)?$/.exec(before);
    if (tag)
      return {
        from: pos - (tag[1]?.length ?? 0),
        validFor: /^[\w]*$/,
        options: componentList().map((component) => ({
          label: component.name,
          detail: "component",
          info: component.meta.description,
          type: "class",
        })),
      };

    const attribute =
      /<([A-Z][\w]*)\b(?:[^<>{}]|\{[^{}]*\})*\s([A-Za-z_$][\w$]*)?$/.exec(
        before,
      );
    const component = attribute && componentsByName().get(attribute[1]);
    if (component?.meta.props?.length)
      return {
        from: pos - (attribute![2]?.length ?? 0),
        validFor: /^[\w$]*$/,
        options: component.meta.props.map((prop) => ({
          label: prop.name,
          detail: prop.type,
          info: prop.description,
          type: "property",
          apply: `${prop.name}={${prop.default ?? defaultFor(prop.type)}}`,
        })),
      };
    return null;
  };
}
