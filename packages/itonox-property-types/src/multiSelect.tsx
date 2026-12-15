/** @jsxImportSource @solidjs/web */
import { ListChecks } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { choiceConfig, choiceText, findOptionByName, validChoice } from "./choice";
import { convertViaText } from "./convert";
import { asList } from "./scalars";
import { ChoiceRenderer } from "./ui/ChoiceRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ChoiceRenderer multiple {...props} />
);

/** Several options from a list; `open` ones (tags) also take unlisted values. */
export const multiSelect = definePropertyType({
  id: "multi-select",
  config: choiceConfig,
  label: "Multi-select",
  icon: ListChecks,
  userCreatable: true,
  presets: [{ label: "Multi-select", config: { options: [] } }],
  // Duplicates are repaired (kept once), not rejected: rejecting would drop
  // every tag of a note saved with a duplicate.
  parse: (raw, type) =>
    Array.isArray(raw) && raw.every((item) => validChoice(type, item))
      ? [...new Set(raw)]
      : undefined,
  toText: (value, type) => asList(value).map((item) => choiceText(type, item)).join(", "),
  isEmpty: (value) => Array.isArray(value) && value.length === 0,
  convert: (value, from, to) =>
    convertViaText(value, from, {
      multiple: true,
      item: (item) => findOptionByName(to, item)?.id,
    }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    "multi-select": z.infer<typeof choiceConfig>;
  }
}
