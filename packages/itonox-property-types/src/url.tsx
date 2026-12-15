/** @jsxImportSource @solidjs/web */
import { Link } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { scalarFromText, validScalar } from "./scalars";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="url" {...props} />
);

export const url = definePropertyType({
  id: "url",
  config: emptyConfig,
  label: "URL",
  icon: Link,
  userCreatable: true,
  parse: (raw) => (validScalar("url", raw) ? raw : undefined),
  toText: (value) => String(value),
  compare: (a, b) => String(a).localeCompare(String(b)),
  convert: (value, from) =>
    convertViaText(value, from, { multiple: false, item: (item) => scalarFromText("url", item) }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    url: z.infer<typeof emptyConfig>;
  }
}
