/** @jsxImportSource @solidjs/web */
import { Match, Switch } from "solid-js";
import { useApp } from "@itonox/core/context";
import { splitDataTag, type DataTagDisplay } from "../dataTags";

/**
 * A tag's text inside a badge. Data tags (`name:value`) follow their name's
 * Display setting; `display` overrides it, e.g. for a preview.
 */
export function TagText(props: { tag: string; display?: DataTagDisplay }) {
  const app = useApp();
  const parts = () => splitDataTag(props.tag);
  const display = () =>
    props.display ??
    app.dataTagSettingsByKey().get(parts()?.key ?? "")?.display ??
    "full";
  return (
    <Switch fallback={props.tag}>
      <Match when={parts() && display() === "value"}>{parts()!.value}</Match>
      <Match when={parts() && display() === "pair"}>
        <span class="inline-flex items-center gap-1" title={props.tag}>
          <span class="opacity-65">{parts()!.key}</span>
          <span class="rounded-[3px] bg-black/15 px-1">{parts()!.value}</span>
        </span>
      </Match>
    </Switch>
  );
}
