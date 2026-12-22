/** @jsxImportSource @solidjs/web */
import { readTags } from "@nox/query/tags";
import { createMemo, Show } from "solid-js";
import { TagEditor } from "./TagEditor";
import { resetTagLook } from "../tags";
import { Button } from "@nox/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nox/ui/Dialog";
import { useServices } from "@nox/core/extensions";

/** Appearance of one tag. */
export function TagCustomizeDialog() {
  const services = useServices();
  const editing = createMemo(() => {
    const name = services.tags.editingTag();
    return name ? services.tags.tagOptions().find((tag) => tag.name === name) : undefined;
  });
  const used = createMemo(() => {
    const tag = editing()?.name.toLowerCase();
    return (
      !!tag &&
      services.notes.all().some((note) => readTags(note).some((item) => item.toLowerCase() === tag))
    );
  });

  return (
    <Dialog
      open={!!editing()}
      onOpenChange={(open) => {
        if (!open) services.tags.setEditingTag(null);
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
                  resetTagLook(services, tag().name);
                  services.tags.setEditingTag(null);
                }}
              >
                {used() ? "Reset tag appearance" : "Remove tag"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  services.tags.setEditingTag(null);
                  services.ui.openSettings("tags");
                }}
              >
                All tags…
              </Button>
              <Button variant="primary" onClick={() => services.tags.setEditingTag(null)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
