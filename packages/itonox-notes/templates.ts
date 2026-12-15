import { withProperty } from "@itonox/properties/model";
import { aiPropertyKeys, isStatePropertyId, newNote, untitledTitles, type Note } from "./notes";

/**
 * Templates are ordinary notes with the built-in `template` property set.
 * Creating a note from one copies its content once: there is no link back,
 * inheritance or sync. `{{property}}` references in the copy stay reactive
 * (they read the new note's properties) and library components it uses stay
 * linked.
 */
export const templateProperty = "template";

export function isTemplate(note: Note) {
  return note.properties?.[templateProperty] === true;
}

/** The note with the template property set or cleared. */
export function setTemplate(note: Note, on: boolean): Note {
  return withProperty(note, templateProperty, on ? true : undefined);
}

/** A new note with a copy of the template's content (not its state). */
export function noteFromTemplate(
  template: Note,
  title = untitledTitles[template.kind],
): Note {
  const created = newNote(template.kind, title);
  // The template's property values are the new note's defaults, minus its AI
  // index and its widgets' synced state.
  const properties = structuredClone(template.properties);
  for (const key of [...aiPropertyKeys, templateProperty]) delete properties?.[key];
  for (const key of Object.keys(properties ?? {}))
    if (isStatePropertyId(key)) delete properties![key];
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
  return note;
}
