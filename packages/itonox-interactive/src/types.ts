import { z } from "zod";

/** Capabilities an interactive note declares in its `interactive:permissions` property. */
export type InteractivePermission = "notes:write";
export const interactivePermissions: readonly InteractivePermission[] = [
  "notes:write",
];

/** A prop of a component, for autocomplete and docs. */
export type ComponentProp = {
  name: string;
  /** A hint: "number", "string", "boolean"... */
  type?: string;
  description?: string;
  /** Example or default value, as source text (inserted by autocomplete). */
  default?: string;
};

const propName = /^[A-Za-z_$][\w$]*$/;

const componentPropSchema = z.looseObject({
  name: z.string().regex(propName),
  type: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  default: z.string().optional().catch(undefined),
});

/** The valid props of untrusted JSON (`node.json`), in order. */
export function parseComponentProps(value: unknown): ComponentProp[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ComponentProp[] => {
    const parsed = componentPropSchema.safeParse(item);
    if (!parsed.success) return [];
    const { name, type, description, default: fallback } = parsed.data;
    return [
      {
        name,
        ...(type !== undefined && { type }),
        ...(description !== undefined && { description }),
        ...(fallback !== undefined && { default: fallback }),
      },
    ];
  });
}

/**
 * `node.json` settings of an interactive note besides its properties. The
 * description is the `description` property and the permissions are the
 * hidden `interactive:permissions` property.
 */
export type InteractiveMeta = {
  /**
   * Marks the note as a library component: its title is the component name
   * and `<Name />` in blocks and interactive notes renders its source.
   * Holds the component's props.
   */
  component?: { props?: ComponentProp[] };
};

/**
 * An interactive note's content: a Solid component (`index.jsx`) rendered in
 * the note view, stored as a folder with `node.json`, `index.jsx` and `assets/`.
 */
export type InteractiveData = {
  source: string;
  meta: InteractiveMeta;
  /** File names in the folder's `assets/` directory (read from disk). */
  assets?: string[];
};

/**
 * Properties holding `useSyncedState` values have IDs starting with this
 * prefix (see `./syncedState`). They are widget state, not note content.
 */
export const statePropertyPrefix = "state/";
export const isStatePropertyId = (id: string) => id.startsWith(statePropertyPrefix);

/** The component a new interactive note starts with. */
export const interactiveStarter = `export default function Component() {
  const [count, setCount] = createSignal(0);
  return (
    <div class="bg-dots flex min-h-full items-start justify-center p-6">
      <section class={cn(Kit.styles.cardSection, "w-full max-w-md")}>
        <h2 class={Kit.styles.sectionLabel}>Get started</h2>
        <p class="m-0 text-sm text-fg-muted">
          Ask the assistant to turn this note into a view, a tool, or a simulation.
        </p>
        <div>
          <Kit.Button variant="secondary" onClick={() => setCount(count() + 1)}>
            Clicked {count()} times
          </Kit.Button>
        </div>
      </section>
    </div>
  );
}
`;
