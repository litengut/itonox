/** @jsxImportSource @solidjs/web */
import { CircleDot } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { choiceConfig, choiceText, findOptionByName, validChoice } from "./choice";
import { convertViaText } from "./convert";
import { asList } from "./scalars";
import { ChoiceRenderer } from "./ui/ChoiceRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ChoiceRenderer multiple={false} {...props} />
);

/** One option from a list. Options carry a `look` (color and icon). */
export const select = definePropertyType({
  id: "select",
  config: choiceConfig,
  label: "Select",
  icon: CircleDot,
  userCreatable: true,
  presets: [{ label: "Select", config: { options: [] } }],
  parse: (raw, type) => (validChoice(type, raw) ? raw : undefined),
  toText: (value, type) => asList(value).map((item) => choiceText(type, item)).join(", "),
  convert: (value, from, to) =>
    convertViaText(value, from, {
      multiple: false,
      item: (item) => findOptionByName(to, item)?.id,
    }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    select: z.infer<typeof choiceConfig>;
  }
}
