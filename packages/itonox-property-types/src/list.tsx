/** @jsxImportSource @solidjs/web */
import { List } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { asList, scalarFromText, scalarKinds, validScalar } from "./scalars";
import { ListRenderer } from "./ui/ListRenderer";

const Render: Component<PropertyRenderProps> = (props) => <ListRenderer {...props} />;

/** A list of values of one kind (text, number, date, checkbox or url). */
const listConfig = z.object({ item: z.enum(["text", "number", "date", "checkbox", "url"]) });

export const list = definePropertyType<"list", z.infer<typeof listConfig>>({
  id: "list",
  config: listConfig,
  label: "List",
  icon: List,
  userCreatable: true,
  presets: [
    { label: "List of text", config: { item: "text" } },
    { label: "List of numbers", config: { item: "number" } },
    { label: "List of dates", config: { item: "date" } },
    { label: "List of checkboxes", config: { item: "checkbox" } },
    { label: "List of URLs", config: { item: "url" } },
  ],
  parse: (raw, { item }) =>
    Array.isArray(raw) && raw.every((entry) => validScalar(item, entry)) ? raw : undefined,
  toText: (value) => asList(value).join(", "),
  isEmpty: (value) => Array.isArray(value) && value.length === 0,
  convert: (value, from, to) =>
    convertViaText(value, from, {
      multiple: true,
      item: (item) => scalarFromText(to.item, item),
    }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    list: z.infer<typeof listConfig>;
  }
}
