/** @jsxImportSource @solidjs/web */
import { Check } from "lucide";
import { For, Show } from "solid-js";
import { iconPalette, tagIcons } from "@nox/property-types/look";
import { type SidebarTag } from "@nox/properties/tags";
import { setTagLook } from "../tags";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { TagColorPicker } from "./TagMenu";
import { useServices } from "@nox/core/extensions";

/**
 * A tag's color and icon. Shared by the Customize tag dialog
 * and the Tags section of Settings; changes apply right away.
 */
export function TagEditor(props: { tag: SidebarTag }) {
  const services = useServices();
  return (
    <>
      <TagColorPicker
        value={props.tag.color}
        onPick={(color) => setTagLook(services, props.tag.name, { color })}
      />
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Tag icons">
        <For each={iconPalette}>
          {(name) => (
            <Button
              variant={props.tag.icon === name ? "secondary" : "outline"}
              size="sm"
              aria-pressed={props.tag.icon === name ? "true" : "false"}
              onClick={() => setTagLook(services, props.tag.name, { icon: name })}
            >
              <Icon icon={tagIcons[name]} size={14} />
              {name}
              <Show when={props.tag.icon === name}>
                <Icon icon={Check} size={12} />
              </Show>
            </Button>
          )}
        </For>
      </div>
    </>
  );
}
