import { findSolidFences } from "../blocks/fence";

/**
 * The component library: reusable Solid components stored as ordinary files
 * in the notes library, so Git sync carries them like notes:
 *
 *   notes/components/<Name>/index.jsx       the component (default export)
 *   notes/components/<Name>/component.json  description, props, updated
 *
 * Components are referenced, not copied: `<ProgressBar value={3} />` in a
 * `solid` block or an interactive note uses the library's current version.
 */

export type ComponentProp = {
  name: string;
  /** A hint for autocomplete and docs: "number", "string", "boolean"… */
  type?: string;
  description?: string;
  /** Example or default value, as source text (inserted by autocomplete). */
  default?: string;
};

export type ComponentMeta = {
  description?: string;
  props?: ComponentProp[];
};

export type ComponentFile = {
  /** PascalCase identifier; also the folder name. */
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

/** `component.json` as stored: the meta fields plus `name` and `updated`. */
export function parseComponentJson(text: string | null): {
  meta: ComponentMeta;
  updated: number;
} {
  let value: unknown = null;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {}
  const record = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const props = Array.isArray(record.props)
    ? record.props.flatMap((item): ComponentProp[] => {
        if (!item || typeof item !== "object") return [];
        const prop = item as Record<string, unknown>;
        if (
          typeof prop.name !== "string" ||
          !/^[A-Za-z_$][\w$]*$/.test(prop.name)
        )
          return [];
        return [
          {
            name: prop.name,
            ...(typeof prop.type === "string" && { type: prop.type }),
            ...(typeof prop.description === "string" && {
              description: prop.description,
            }),
            ...(typeof prop.default === "string" && { default: prop.default }),
          },
        ];
      })
    : [];
  return {
    meta: {
      ...(typeof record.description === "string" && {
        description: record.description,
      }),
      ...(props.length && { props }),
    },
    updated: Number.isFinite(record.updated) ? (record.updated as number) : 0,
  };
}

export function componentJson(component: ComponentFile) {
  return (
    JSON.stringify(
      {
        name: component.name,
        ...component.meta,
        updated: component.updated,
      },
      null,
      2,
    ) + "\n"
  );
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
  interactive?: { source: string };
};

/** Notes, blocks and components that use `name`. */
export function findComponentUsages(
  name: string,
  notes: readonly UsageNote[],
  components: readonly ComponentFile[] = [],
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
      usesComponent(note.interactive.source, name)
    ) {
      usages.push({ noteId: note.id, title: note.title, kind: "interactive" });
    }
  }
  for (const component of components)
    if (component.name !== name && usesComponent(component.source, name))
      usages.push({
        noteId: component.name,
        title: component.name,
        kind: "component",
      });
  return usages;
}
