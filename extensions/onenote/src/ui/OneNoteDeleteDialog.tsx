/** @jsxImportSource @solidjs/web */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Check } from "lucide";
import { createEffect, createSignal, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { Button, buttonClass } from "@itonox/ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";
import { Icon } from "@itonox/ui/Icon";
import { alert, checkbox, checkboxIndicator, checkRow, dialogForm } from "@itonox/ui/styles";
import { readableError } from "@itonox/ui/errors";

/** Asks whether to delete a synced page from OneNote too, or only the local copy. */
export function OneNoteDeleteDialog() {
  const app = useApp();
  const [ack, setAck] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  createEffect(
    () => app.deleteOneNoteTarget(),
    () => {
      setAck(false);
      setBusy(false);
      setError("");
    },
  );

  async function confirm(remote: boolean) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      await app.confirmDeleteOneNote(remote);
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={!!app.deleteOneNoteTarget()}
      onOpenChange={(open) => {
        if (!open && !busy()) app.closeDeleteOneNote();
      }}
      dismissible={!busy()}
    >
      <Show when={app.deleteOneNoteTarget()?.oneNote ? app.deleteOneNoteTarget() : undefined}>
        {(target) => (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Permanently delete OneNote page?</DialogTitle>
              <DialogDescription>
                “{target().title}” in {target().oneNote!.notebookName} /{" "}
                {target().oneNote!.sectionName}
              </DialogDescription>
            </DialogHeader>
            <div class={dialogForm}>
              <div class={alert("danger")} role="alert">
                <span>
                  <strong>You should not delete this unless you are sure.</strong>{" "}
                  Deleting a page from OneNote directly rewrites the{" "}
                  <code>.one</code> section file on SharePoint, skips OneNote’s
                  recycle bin, and is <strong>permanent and irreversible</strong>.
                </span>
              </div>
              <label class={checkRow}>
                <Checkbox
                  class={checkbox}
                  checked={ack()}
                  disabled={busy()}
                  onCheckedChange={(checked) => setAck(checked === true)}
                >
                  <CheckboxIndicator class={checkboxIndicator}>
                    <Icon icon={Check} size={11} strokeWidth={3.5} />
                  </CheckboxIndicator>
                </Checkbox>
                <span>
                  I understand that deleting this page from OneNote is
                  irreversible and cannot be undone.
                </span>
              </label>
              <Show when={error()}>
                <div class={alert("danger")} role="alert">
                  {error()}
                </div>
              </Show>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")} disabled={busy()}>
                  Cancel
                </DialogClose>
                <Button
                  variant="outline"
                  disabled={busy()}
                  onClick={() => void confirm(false)}
                >
                  Local copy only
                </Button>
                <Button
                  variant="destructive"
                  disabled={!ack() || busy()}
                  onClick={() => void confirm(true)}
                >
                  {busy() ? "Deleting…" : "Delete from OneNote"}
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
