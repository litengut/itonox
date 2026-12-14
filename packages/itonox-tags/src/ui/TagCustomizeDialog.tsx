/** @jsxImportSource @solidjs/web */
import { createMemo, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { TagEditor } from "./TagEditor";
import { Button } from "@itonox/ui/Button";
import { readTags } from "@itonox/tags/properties/model";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";

/** Appearance, Show as and parents of one tag. */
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
      app.notes().some((note) => readTags(note).some((item) => item.toLowerCase() === tag))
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
          <DialogContent class="w-[min(560px,calc(100vw-32px))]">
            <DialogHeader>
              <DialogTitle>Customize tag</DialogTitle>
              <DialogDescription>
                Choose how {tag().tag} looks and behaves.
              </DialogDescription>
            </DialogHeader>
            <TagEditor tag={tag()} />
            <DialogFooter>
              <Show when={!tag().automatic}>
                <Button
                  variant="ghost"
                  class="me-auto"
                  onClick={() => {
                    app.removeCategory(tag().tag);
                    app.setEditingTag(null);
                  }}
                >
                  {used() ? "Reset tag appearance" : "Remove tag"}
                </Button>
              </Show>
              <Button
                variant="ghost"
                onClick={() => {
                  app.setEditingTag(null);
                  app.openSettings("tags");
                }}
              >
                All tags…
              </Button>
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
