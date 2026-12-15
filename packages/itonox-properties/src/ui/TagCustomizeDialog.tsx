/** @jsxImportSource @solidjs/web */
import { createMemo, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { TagEditor } from "./TagEditor";
import { resetTagLook } from "../tagOptions";
import { Button } from "@itonox/ui/Button";
import { readTags } from "@itonox/properties/model";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";

/** Appearance of one tag. */
export function TagCustomizeDialog() {
  const app = useApp();
  const editing = createMemo(() => {
    const name = app.editingTag();
    return name ? app.tagOptions().find((tag) => tag.name === name) : undefined;
  });
  const used = createMemo(() => {
    const tag = editing()?.name.toLowerCase();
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
                Choose how {tag().name} looks and behaves.
              </DialogDescription>
            </DialogHeader>
            <TagEditor tag={tag()} />
            <DialogFooter>
              <Button
                variant="ghost"
                class="me-auto"
                onClick={() => {
                  resetTagLook(app, tag().name);
                  app.setEditingTag(null);
                }}
              >
                {used() ? "Reset tag appearance" : "Remove tag"}
              </Button>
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
