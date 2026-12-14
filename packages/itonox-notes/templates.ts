import { hasTag, readTags, withTags } from "@itonox/properties/model";
import { aiPropertyKeys, newNote, untitledTitles, type Note } from "./notes";

/**
 * Templates are ordinary notes tagged `template`. Creating a note from one
 * copies its content once: there is no link back, inheritance or sync.
 * `{{property}}` references in the copy stay reactive (they read the new
 * note's properties) and library components it uses stay linked.
 */
export const templateTag = "template";

export function isTemplate(note: Note) {
  return hasTag(note, templateTag);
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
  // The template's property values are the new note's defaults, minus its AI index.
  const properties = structuredClone(template.properties);
  for (const key of aiPropertyKeys) delete properties?.[key];
  const note: Note = {
    ...created,
    ...(properties && { properties }),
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
  return withTags(note, tags);
}
