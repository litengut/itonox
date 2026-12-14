import { readTags, withTags } from "@itonox/tags/properties/model";
import { newNote, untitledTitles, type Note } from "./notes";

/**
 * Templates are ordinary notes tagged `template`. Creating a note from one
 * copies its content once: there is no link back, inheritance or sync.
 * `{{property}}` references in the copy stay reactive (they read the new
 * note's properties) and library components it uses stay linked.
 */
export const templateTag = "template";

export function isTemplate(note: Note) {
  return readTags(note).some((tag) => tag.toLowerCase() === templateTag);
}

/** The note with the template tag added or removed. */
export function setTemplate(note: Note, on: boolean): Note {
  const tags = readTags(note).filter(
    (tag) => tag.toLowerCase() !== templateTag,
  );
  return withTags(note, on ? [...tags, templateTag] : tags);
}

/** A new note with a copy of the template's content (not its state). */
export function noteFromTemplate(
  template: Note,
  title = untitledTitles[template.kind],
): Note {
  const created = newNote(template.kind, title);
  const tags = readTags(template).filter(
    (tag) => tag.toLowerCase() !== templateTag,
  );
  // TODO(property-system): apply the template's property defaults to the new
  // note once typed properties are on main.
  const note: Note = {
    ...created,
    markdown: template.markdown,
    elements: structuredClone(template.elements) as Note["elements"],
    files: structuredClone(template.files),
    ...(template.interactive && {
      interactive: {
        source: template.interactive.source,
        meta: structuredClone(template.interactive.meta),
      },
    }),
  };
  return tags.length ? withTags(note, tags) : note;
}
