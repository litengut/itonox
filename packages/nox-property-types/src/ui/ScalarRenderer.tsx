/** @jsxImportSource @solidjs/web */
import { Show } from "solid-js";
import type { PropertyRenderProps } from "@nox/core/properties";
import { asList, dayKey, type ScalarKind } from "../scalars";
import { ScalarField } from "./ScalarField";
import { useServices } from "@nox/core/extensions";

/** The text a scalar shows when it is not being edited. */
function shown(kind: ScalarKind | "datetime", value: PropertyRenderProps["value"]) {
  const item = asList(value)[0];
  if (item === undefined) return "";
  return kind === "datetime" ? dayKey(Number(item)) : String(item);
}

/**
 * Shows a scalar value, or edits it in the panel when the property is
 * editable. Datetimes are set by the app and only shown.
 */
export function ScalarRenderer(props: PropertyRenderProps & { kind: ScalarKind | "datetime" }) {
  const { library } = useServices();
  return (
    <Show
      when={props.place === "panel" && props.onChange && props.kind !== "datetime"}
      fallback={<span class="property-text">{shown(props.kind, props.value)}</span>}
    >
      <ScalarField
        kind={props.kind === "datetime" ? "text" : props.kind}
        value={asList(props.value)[0]}
        label={props.property.name}
        autofocus={props.autofocus}
        disabled={!library.ready()}
        onCommit={(value) => props.onChange?.(value)}
      />
    </Show>
  );
}
