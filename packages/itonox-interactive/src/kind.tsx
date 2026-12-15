/** @jsxImportSource @solidjs/web */
import { Blocks } from "lucide";
import { z } from "zod";
import type { NoteKindSpec } from "@itonox/core/notes";
import { InteractiveView } from "./renderer/InteractiveView";
import { parseComponentProps, interactiveStarter, type InteractiveData } from "./types";

const metaSchema = z.looseObject({
  component: z.looseObject({ props: z.unknown().optional() }).optional(),
});

const dataSchema = z.looseObject({
  source: z.string().catch(""),
  meta: metaSchema.catch({}),
  assets: z.array(z.string()).optional().catch(undefined),
});

/** Untrusted disk data of an interactive note → its content fields. */
export function parseInteractiveData(raw: unknown): InteractiveData {
  const { source, meta, assets } = dataSchema.parse(raw ?? {});
  const props = meta.component ? parseComponentProps(meta.component.props) : undefined;
  return {
    source,
    meta: props ? { component: props.length ? { props } : {} } : {},
    ...(assets?.length && { assets }),
  };
}

/** The interactive note kind: a Solid component in a sandbox. */
export const interactiveKind: NoteKindSpec<"interactive"> = {
  kind: "interactive",
  label: "Interactive",
  untitled: "Untitled interactive note",
  icon: Blocks,
  create: () => ({ source: interactiveStarter, meta: {} }),
  copy: (data) => ({ source: data.source, meta: structuredClone(data.meta) }),
  parse: parseInteractiveData,
  text: (data) => data.source,
  // Cards show the `description` property instead of the source.
  preview: () => "",
  view: (props) => <InteractiveView active={props.active} />,
};
