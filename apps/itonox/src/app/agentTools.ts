import {
  CaptureUpdateAction,
  getContainerElement,
  newElementWith,
  refreshTextDimensions,
} from "@excalidraw/element";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ToolCall } from "../../agent";
import {
  cleanTitle,
  elementText,
  noteDescription,
  parseTags,
  preview,
  searchNotes,
  type Note,
} from "../notes";

export type ToolDeps = {
  notes: () => Note[];
  activeId: () => string | null;
  api: () => ExcalidrawImperativeAPI | null;
  update: (id: string, change: (note: Note) => Note) => void;
};

function addElements(
  instance: ExcalidrawImperativeAPI,
  value: Extract<ToolCall, { name: "add_elements" }>["args"]["elements"],
) {
  const skeletons = value.map(({ type, text, ...element }) =>
    type === "text"
      ? { ...element, type, text: text ?? "" }
      : {
          ...element,
          type,
          fillStyle: element.backgroundColor ? ("solid" as const) : undefined,
        },
  );
  const elementsMap = instance.getSceneElementsMapIncludingDeleted();
  const elements = convertToExcalidrawElements(skeletons).map((element) => {
    if (element.type !== "text" || !element.subtype) return element;
    const dimensions = refreshTextDimensions(element, null, elementsMap);
    return newElementWith(element, dimensions ?? {});
  });
  instance.updateScene({
    elements: [...instance.getSceneElementsIncludingDeleted(), ...elements],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  instance.scrollToContent(elements, { animate: true });
  return { ids: elements.map((element) => element.id) };
}

/** The handler for tool calls from Claude, which run against the live notes and canvas. */
export function createToolHandler(deps: ToolDeps) {
  const handle = (call: ToolCall): unknown => {
    const { name, args, noteId } = call;
    const notes = deps.notes();
    const item = notes.find((entry) => entry.id === noteId);
    if (!item) throw new Error("The note was deleted.");
    const isActive = deps.activeId() === noteId;
    const instance = isActive ? deps.api() : null;
    if (name === "search_notes")
      return searchNotes(notes, args.query)
        .slice(0, 20)
        .map(({ note }) => ({
          id: note.id,
          title: note.title,
          kind: note.kind,
          tags: note.tags ?? [],
          description: noteDescription(note),
          preview: preview(note).slice(0, 320),
          isOpenNote: note.id === noteId,
        }));
    if (name === "read_note" && args.noteId && args.noteId !== noteId) {
      const other = notes.find((entry) => entry.id === args.noteId);
      if (!other) throw new Error("No note has that ID.");
      return handle({
        ...call,
        noteId: other.id,
        args: { offset: args.offset },
      } as ToolCall);
    }
    if (name === "read_note") {
      const offset = args.offset ?? 0;
      const elements = (instance?.getSceneElements() ?? item.elements).filter(
        (element) => !element.isDeleted,
      );
      return {
        id: item.id,
        title: item.title,
        kind: item.kind,
        tags: item.tags ?? [],
        description: noteDescription(item),
        markdown:
          item.kind === "markdown"
            ? item.markdown.slice(offset, offset + 16000)
            : undefined,
        selected: instance?.getAppState().selectedElementIds,
        elements:
          item.kind === "canvas"
            ? elements.slice(offset, offset + 100).map((e) => ({
                id: e.id,
                type: e.type,
                subtype: e.subtype,
                text: elementText(e).slice(0, 2500),
                strokeColor: e.strokeColor,
                backgroundColor: e.backgroundColor,
                customData:
                  e.subtype === "math"
                    ? {
                        useTex: e.customData?.useTex,
                        mathMode:
                          e.customData?.mathMode ??
                          (e.customData?.mathOnly === undefined
                            ? undefined
                            : e.customData.mathOnly
                            ? "math"
                            : "mixed"),
                      }
                    : undefined,
                x: e.x,
                y: e.y,
                width: e.width,
                height: e.height,
              }))
            : undefined,
        nextOffset:
          item.kind === "markdown"
            ? item.markdown.length > offset + 16000
              ? offset + 16000
              : null
            : elements.length > offset + 100
            ? offset + 100
            : null,
      };
    }
    if (!isActive) throw new Error("Open the original note to allow edits.");
    if (name === "set_title") {
      const title = cleanTitle(args.title);
      if (!title) throw new Error("Enter a title.");
      deps.update(noteId, (value) => ({ ...value, title, updated: Date.now() }));
      return { title };
    }
    if (name === "set_tags") {
      const tags = parseTags(args.tags.join(","));
      deps.update(noteId, (value) => ({ ...value, tags, updated: Date.now() }));
      return { tags };
    }
    if (name === "delete_elements" && instance) {
      const ids = new Set(args.ids);
      let deleted = 0;
      instance.updateScene({
        elements: instance.getSceneElementsIncludingDeleted().map((element) => {
          if (!ids.has(element.id) || element.isDeleted || element.locked)
            return element;
          deleted++;
          return newElementWith(element, { isDeleted: true });
        }),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { deleted };
    }
    if (name === "append_markdown" && item.kind === "markdown") {
      deps.update(noteId, (value) => ({
        ...value,
        markdown: [value.markdown, args.text].filter(Boolean).join("\n\n"),
        updated: Date.now(),
      }));
      return { changed: true };
    }
    if (name === "add_elements" && instance)
      return addElements(instance, args.elements);
    if (name === "edit_text" && instance) {
      const original = instance
        .getSceneElements()
        .find((element) => element.id === args.id);
      if (original?.type !== "text" || original.locked)
        throw new Error("Choose an unlocked text element.");
      const elementsMap = instance.getSceneElementsMapIncludingDeleted();
      const source = {
        text: args.text,
        originalText: args.text,
        rawText: args.text,
      };
      const dimensions = refreshTextDimensions(
        { ...original, ...source },
        getContainerElement(original, elementsMap),
        elementsMap,
        args.text,
      );
      const next = newElementWith(original, { ...source, ...dimensions });
      instance.updateScene({
        elements: instance
          .getSceneElementsIncludingDeleted()
          .map((element) => (element.id === original.id ? next : element)),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { changed: true };
    }
    throw new Error("This tool requires a matching open note.");
  };
  return handle;
}
