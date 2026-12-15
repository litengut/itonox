/** @jsxImportSource @solidjs/web */
import { SquareCheck } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { scalarFromText, validScalar } from "./scalars";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="checkbox" {...props} />
);

export const checkbox = definePropertyType({
  id: "checkbox",
  config: emptyConfig,
  label: "Checkbox",
  icon: SquareCheck,
  userCreatable: true,
  initial: false,
  parse: (raw) => (validScalar("checkbox", raw) ? raw : undefined),
  toText: (value) => String(value),
  isEmpty: (value) => value === undefined,
  compare: (a, b) => Number(a === true) - Number(b === true),
  convert: (value, from) =>
    convertViaText(value, from, { multiple: false, item: (item) => scalarFromText("checkbox", item) }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    checkbox: z.infer<typeof emptyConfig>;
  }
}
