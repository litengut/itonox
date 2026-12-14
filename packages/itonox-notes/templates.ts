import { newNote, untitledTitles, type Note } from "./notes";

/**
 * Templates are ordinary notes tagged `template`. Creating a note from one
 * copies its content once: there is no link back, inheritance or sync.
 * `{{property}}` references in the copy stay reactive (they read the new
 * note's properties) and library components it uses stay linked.
 */
export const templateTag = "template";

export function isTemplate(note: Pick<Note, "tags">) {
  return !!note.tags?.some((tag) => tag.toLowerCase() === templateTag);
}

/** A new note with a copy of the template's content (not its state). */
export function noteFromTemplate(
  template: Note,
  title = untitledTitles[template.kind],
): Note {
  const created = newNote(template.kind, title);
  const tags = template.tags?.filter(
    (tag) => tag.toLowerCase() !== templateTag,
  );
  // TODO(property-system): apply the template's property defaults to the new
  // note once typed properties are on main.
  return {
    ...created,
    markdown: template.markdown,
    elements: structuredClone(template.elements) as Note["elements"],
    files: structuredClone(template.files),
    ...(tags?.length && { tags }),
    ...(template.interactive && {
      interactive: {
        source: template.interactive.source,
        meta: structuredClone(template.interactive.meta),
      },
    }),
  };
}
