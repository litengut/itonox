/** @jsxImportSource @solidjs/web */
import { Hash } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { scalarFromText, validScalar } from "./scalars";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="number" {...props} />
);

export const number = definePropertyType({
  id: "number",
  config: emptyConfig,
  label: "Number",
  icon: Hash,
  userCreatable: true,
  parse: (raw) => (validScalar("number", raw) ? raw : undefined),
  toText: (value) => String(value),
  compare: (a, b) => Number(a) - Number(b),
  convert: (value, from) =>
    convertViaText(value, from, { multiple: false, item: (item) => scalarFromText("number", item) }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    number: z.infer<typeof emptyConfig>;
  }
}
