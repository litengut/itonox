/** @jsxImportSource @solidjs/web */
import { Type } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { asList, scalarFromText } from "./scalars";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="text" {...props} />
);

export const text = definePropertyType({
  id: "text",
  config: emptyConfig,
  label: "Text",
  icon: Type,
  userCreatable: true,
  parse: (raw) => (typeof raw === "string" ? raw : undefined),
  toText: (value) => asList(value).join(", "),
  isEmpty: (value) => typeof value === "string" && value.trim() === "",
  compare: (a, b) =>
    String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true }),
  convert: (value, from) =>
    convertViaText(value, from, { multiple: false, item: (item) => scalarFromText("text", item) }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    text: z.infer<typeof emptyConfig>;
  }
}
