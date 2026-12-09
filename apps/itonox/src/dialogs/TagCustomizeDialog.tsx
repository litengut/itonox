/** @jsxImportSource @solidjs/web */
import { Check } from "lucide";
import { createMemo, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { tagIcons } from "../sidebarModel";
import { TagColorPicker } from "../tags/TagMenu";
import { Button } from "../ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/Dialog";
import { Icon } from "../ui/Icon";

/** Color and icon of one tag. */
export function TagCustomizeDialog() {
  const app = useApp();
  const editing = createMemo(() => {
    const name = app.editingTag();
    return name ? app.categories().find((category) => category.tag === name) : undefined;
  });
  const used = createMemo(() => {
    const tag = editing()?.tag.toLowerCase();
    return (
      !!tag &&
      app.notes().some((note) => note.tags?.some((item) => item.toLowerCase() === tag))
    );
  });

  return (
    <Dialog
      open={!!editing()}
      onOpenChange={(open) => {
        if (!open) app.setEditingTag(null);
      }}
    >
      <Show when={editing()}>
        {(tag) => (
          <DialogContent class="dialog-wide">
            <DialogHeader>
              <DialogTitle>Customize tag</DialogTitle>
              <DialogDescription>
                Choose how {tag().tag} looks and behaves.
              </DialogDescription>
            </DialogHeader>
            <TagColorPicker
              value={tag().color}
              onPick={(color) => app.setTagAppearance(tag().tag, { color })}
            />
            <div class="tag-icon-palette" role="group" aria-label="Tag icons">
              <For each={app.tagIconNames}>
                {(name) => (
                  <Button
                    variant={tag().icon === name ? "secondary" : "outline"}
                    size="sm"
                    aria-pressed={tag().icon === name ? "true" : "false"}
                    onClick={() => app.setTagAppearance(tag().tag, { icon: name })}
                  >
                    <Icon icon={tagIcons[name]} size={14} />
                    {name}
                    <Show when={tag().icon === name}>
                      <Icon icon={Check} size={12} />
                    </Show>
                  </Button>
                )}
              </For>
            </div>
            <div class="tag-option">
              <div>
                <p class="tag-option-label">Folder</p>
                <p class="tag-option-hint">
                  Group notes with this tag into a folder in OneNote and tree queries.
                </p>
              </div>
              <div class="tag-segment" role="group" aria-label="Folder">
                <For
                  each={[
                    ["Auto", undefined],
                    ["Always", true],
                    ["Never", false],
                  ] as const}
                >
                  {([label, folder]) => {
                    const selected = () => tag().folder === folder;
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
                        onClick={() => app.setTagAppearance(tag().tag, { folder })}
                      >
                        {label}
                      </Button>
                    );
                  }}
                </For>
              </div>
            </div>
            <DialogFooter>
              <Show when={!tag().automatic}>
                <Button
                  variant="ghost"
                  class="dialog-footer-start"
                  onClick={() => {
                    app.removeCategory(tag().tag);
                    app.setEditingTag(null);
                  }}
                >
                  {used() ? "Reset tag appearance" : "Remove tag"}
                </Button>
              </Show>
              <Button variant="primary" onClick={() => app.setEditingTag(null)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
