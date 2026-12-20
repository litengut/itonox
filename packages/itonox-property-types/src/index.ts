import { defineExtension, points } from "@itonox/core/extensions";
import { checkbox } from "./checkbox";
import { date } from "./date";
import { datetime } from "./datetime";
import { json } from "./json";
import { list } from "./list";
import { multiSelect } from "./multiSelect";
import { number } from "./number";
import { builtinProperties } from "./properties";
import { select } from "./select";
import { set } from "./set";
import { text } from "./text";
import { url } from "./url";

export { checkbox, date, datetime, json, list, multiSelect, number, select, set, text, url };
export { builtinProperties };
export * from "./choice";
export * from "./convert";
export * from "./look";
export * from "./scalars";

export const builtinPropertyTypes = [
  text,
  number,
  date,
  datetime,
  checkbox,
  url,
  select,
  multiSelect,
  list,
  set,
  json,
] as const;

/** The built-in property types and properties, as ordinary contributions. */
export const propertyTypesExtension = defineExtension({
  id: "property-types",
  name: "Property types",
  locked: true,
  activate(ext) {
    for (const type of builtinPropertyTypes) ext.contribute(points.propertyTypes, type);
    for (const contribution of builtinProperties)
      ext.contribute(points.properties, contribution);
  },
});
