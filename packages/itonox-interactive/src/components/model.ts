import type { ComponentProp, Note } from "@itonox/notes";
import { findSolidFences } from "../blocks/fence";

/**
 * The component library: reusable Solid components that are ordinary
 * interactive notes marked `meta.component` (see `InteractiveMeta`). The
 * note's title is the component's name, its source the component (default
 * export), and `meta.component.props` its props.
 *
 * Components are referenced, not copied: `<ProgressBar value={3} />` in a
 * `solid` block or an interactive note uses the library's current version.
 */

export type { ComponentProp };

export type ComponentMeta = {
  description?: string;
  props?: ComponentProp[];
};

export type ComponentFile = {
  /** The component note's ID. */
  id: string;
  /** PascalCase identifier: the note's title. */
  name: string;
  source: string;
  meta: ComponentMeta;
  updated: number;
};

/** A valid component name: a PascalCase JavaScript identifier. */
export const componentNamePattern = /^[A-Z][A-Za-z0-9]{0,63}$/;

/** Names a component can't take: the globals every block and note already has. */
const reservedNames = new Set([
  "Solid",
  "Web",
  "UI",
  "Kit",
  "Icons",
  "Icon",
  "Portal",
  "Dynamic",
  "For",
  "Show",
  "Switch",
  "Match",
  "Index",
  "Errored",
  "Loading",
  "Repeat",
  "Reveal",
  "Block",
]);

export function componentNameProblem(name: string) {
  if (!componentNamePattern.test(name))
    return "Use a PascalCase name with letters and digits, like ProgressBar.";
  if (reservedNames.has(name)) return `${name} is a built-in name.`;
  return null;
}

export const componentStarter = (
  name: string,
) => `export default function ${name}(props) {
  return (
    <div class="rounded-md border border-border p-3 text-sm">
      {props.children ?? "${name}"}
    </div>
  );
}
`;

/** A library component's name is its note's title, when that is a valid name. */
export function componentFromNote(note: Note): ComponentFile | null {
  const component = note.interactive?.meta.component;
  const name = note.title.trim();
  if (note.kind !== "interactive" || !component || componentNameProblem(name))
    return null;
  const { description } = note.interactive!.meta;
  return {
    id: note.id,
    name,
    source: note.interactive!.source,
    meta: {
      ...(description && { description }),
      ...(component.props?.length && { props: component.props }),
    },
    updated: note.updated,
  };
}

/** Capitalized identifiers in a source: candidates for component references. */
export function capitalizedNames(source: string) {
  return new Set(source.match(/\b[A-Z][A-Za-z0-9]*\b/g) ?? []);
}

/**
 * Components a source uses, with the components those use, in dependency
 * order (a component comes after the ones it uses, cycles aside).
 */
export function referencedComponents(
  source: string,
  library: ReadonlyMap<string, ComponentFile>,
) {
  const order: string[] = [];
  const visiting = new Set<string>();
  const visit = (text: string) => {
    for (const name of capitalizedNames(text)) {
      const component = library.get(name);
      if (!component || visiting.has(name)) continue;
      visiting.add(name);
      visit(component.source);
      order.push(name);
    }
  };
  visit(source);
  return order;
}

/**
 * The first JSX tag in `source` that names a component nobody defines: not
 * in the library, not a global, and not declared in the code itself. When a
 * library component's code declares that name (`export default function
 * StarRating` saved as `Rating`), `suggestion` is the library name to use.
 */
export function missingComponent(
  source: string,
  library: ReadonlyMap<string, ComponentFile>,
  globals: Iterable<string>,
): { name: string; line: number; suggestion?: string } | undefined {
  const known = new Set(globals);
  const declared = new RegExp(
    String.raw`\b(?:function\*?|class|const|let|var|type|interface)\s+([A-Z][A-Za-z0-9]*)\b`,
    "g",
  );
  for (const match of source.matchAll(declared)) known.add(match[1]);
  // JSX tags only: `createSignal<Item>(…)` is a type argument, not a tag.
  // Destructured or parameter names: `{ Item }`, `(Row) =>`.
  for (const match of source.matchAll(
    /[{(,]\s*([A-Z][A-Za-z0-9]*)\s*(?=[,}):=])/g,
  ))
    known.add(match[1]);
  for (const match of source.matchAll(
    /(?<![\w$.)\]])<([A-Z][A-Za-z0-9]*)(?=[\s/>])/g,
  )) {
    const name = match[1];
    if (library.has(name) || known.has(name)) continue;
    const line = source.slice(0, match.index).split("\n").length;
    const declares = new RegExp(
      String.raw`\b(?:function|class|const)\s+${name}\b`,
    );
    const suggestion = [...library.values()].find((component) =>
      declares.test(component.source),
    )?.name;
    return { name, line, ...(suggestion && { suggestion }) };
  }
  return undefined;
}

/** Where a component's name appears as a JSX tag: `<Name` followed by space, `/` or `>`. */
export function usesComponent(source: string, name: string) {
  return new RegExp(`<${name}(?=[\\s/>])`).test(source);
}

export type ComponentUsage = {
  noteId: string;
  title: string;
  kind: "block" | "interactive" | "component";
  /** Block key, for `solid` blocks. */
  block?: string;
};

type UsageNote = {
  id: string;
  title: string;
  kind: string;
  markdown: string;
  interactive?: { source: string; meta?: { component?: unknown } };
};

/** Notes, blocks and components that use `name`. */
export function findComponentUsages(
  name: string,
  notes: readonly UsageNote[],
): ComponentUsage[] {
  const usages: ComponentUsage[] = [];
  for (const note of notes) {
    if (note.kind === "markdown" && note.markdown.includes(`<${name}`)) {
      for (const fence of findSolidFences(note.markdown))
        if (usesComponent(fence.source, name))
          usages.push({
            noteId: note.id,
            title: note.title,
            kind: "block",
            block: fence.key,
          });
    } else if (
      note.kind === "interactive" &&
      note.interactive &&
      note.title.trim() !== name &&
      usesComponent(note.interactive.source, name)
    ) {
      usages.push({
        noteId: note.id,
        title: note.title,
        kind: note.interactive.meta?.component ? "component" : "interactive",
      });
    }
  }
  return usages;
}
