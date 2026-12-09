/** @jsxImportSource @solidjs/web */
import { Check } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "../app/context";
import { tagIcons, type Category } from "../sidebarModel";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { TagColorPicker } from "./TagMenu";

const folderChoices = [
  ["Auto", undefined],
  ["Always", true],
  ["Never", false],
] as const;

/**
 * A tag's color, icon and folder setting. Shared by the Customize tag dialog
 * and the Tags section of Settings; changes apply right away.
 */
export function TagEditor(props: { tag: Category }) {
  const app = useApp();
  return (
    <>
      <TagColorPicker
        value={props.tag.color}
        onPick={(color) => app.setTagAppearance(props.tag.tag, { color })}
      />
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Tag icons">
        <For each={app.tagIconNames}>
          {(name) => (
            <Button
              variant={props.tag.icon === name ? "secondary" : "outline"}
              size="sm"
              aria-pressed={props.tag.icon === name ? "true" : "false"}
              onClick={() => app.setTagAppearance(props.tag.tag, { icon: name })}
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
      <div class="flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
        <div>
          <p class="m-0 text-[13px] font-medium">Folder</p>
          <p class="mt-0.5 mb-0 text-xs text-surface-muted">
            Group notes with this tag into a folder in OneNote and tree queries.
          </p>
        </div>
        <div class="flex flex-none gap-1" role="group" aria-label="Folder">
          <For each={folderChoices}>
            {([label, folder]) => {
              const selected = () => props.tag.folder === folder;
              return (
                <Button
                  variant={selected() ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={selected() ? "true" : "false"}
                  title={
                    folder === undefined
                      ? "Become a folder when the tag splits notes cleanly"
                      : undefined
                  }
                  onClick={() => app.setTagAppearance(props.tag.tag, { folder })}
                >
                  {label}
                </Button>
              );
            }}
          </For>
        </div>
      </div>
    </>
  );
}
