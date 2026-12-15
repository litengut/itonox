/** @jsxImportSource @solidjs/web */
import { Check } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { tagIcons } from "@itonox/property-types/look";
import { type SidebarTag } from "@itonox/properties/tags";
import { setTagLook } from "../tags";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { TagColorPicker } from "./TagMenu";

/**
 * A tag's color and icon. Shared by the Customize tag dialog
 * and the Tags section of Settings; changes apply right away.
 */
export function TagEditor(props: { tag: SidebarTag }) {
  const app = useApp();
  return (
    <>
      <TagColorPicker
        value={props.tag.color}
        onPick={(color) => setTagLook(app, props.tag.name, { color })}
      />
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Tag icons">
        <For each={app.tagIconNames}>
          {(name) => (
            <Button
              variant={props.tag.icon === name ? "secondary" : "outline"}
              size="sm"
              aria-pressed={props.tag.icon === name ? "true" : "false"}
              onClick={() => setTagLook(app, props.tag.name, { icon: name })}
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
