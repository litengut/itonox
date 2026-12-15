/** @jsxImportSource @solidjs/web */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Check } from "lucide";
import { createEffect, createSignal, Show } from "solid-js";
import type { CoreServices } from "@itonox/core/extensions";
import { noteTitle, type Note } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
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
import { bumpOneNoteSync } from "./OneNoteUI";
import { oneNoteApi } from "../client";

const [target, setTarget] = createSignal<Note | null>(null);

/** Note deleter: synced OneNote pages get this dialog instead of the usual question. */
export function askDeleteOneNote(note: Note) {
  if (!prop(note, "onenote:link")) return false;
  setTarget(note);
  return true;
}

/** Asks whether to delete a synced page from OneNote too, or only the local copy. */
export function OneNoteDeleteDialog(props: { services: CoreServices }) {
  const [ack, setAck] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  createEffect(
    () => target(),
    () => {
      setAck(false);
      setBusy(false);
      setError("");
    },
  );

  /** Deletes the local copy, or (remote) the OneNote page too. */
  async function remove(note: Note, remote: boolean) {
    const { services } = props;
    const title = noteTitle(note);
    if (!remote) {
      services.notes.remove(note.id);
      services.ui.message(
        `Removed local copy of “${title}”. It will return on the next OneNote sync unless deleted in OneNote.`,
      );
      return;
    }
    const link = prop(note, "onenote:link")!;
    await oneNoteApi.invoke("delete-page", {
      siteUrl: link.siteUrl,
      sectionPath: link.sectionPath,
      pageId: link.pageId,
    });
    services.notes.remove(note.id);
    bumpOneNoteSync();
    services.ui.message(
      `Permanently deleted “${title}” from ${link.sectionName} in OneNote.`,
    );
  }

  async function confirm(remote: boolean) {
    const note = target();
    if (busy() || !note) return;
    setBusy(true);
    setError("");
    try {
      await remove(note, remote);
      setTarget(null);
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={!!target()}
      onOpenChange={(open) => {
        if (!open && !busy()) setTarget(null);
      }}
      dismissible={!busy()}
    >
      <Show when={target()}>
        {(note) => (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Where do you want to delete this page?</DialogTitle>
              <DialogDescription>
                “{noteTitle(note())}” in {prop(note(), "onenote:link")!.notebookName} /{" "}
                {prop(note(), "onenote:link")!.sectionName}. If you remove only the local
                copy, the page will return on the next OneNote sync.
              </DialogDescription>
            </DialogHeader>
            <div class={dialogForm}>
              <div class={alert("danger")} role="alert">
                <span>
                  <strong>Deleting from OneNote is permanent.</strong>{" "}
                  This removes the local copy and rewrites the <code>.one</code>{" "}
                  section file on SharePoint, bypassing OneNote’s recycle bin.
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
                  I understand that I can’t undo deletion from OneNote.
                </span>
              </label>
              <Show when={error()}>
                <div class={alert("danger")} role="alert">
                  {error()}
                </div>
              </Show>
              <DialogFooter class="flex-wrap">
                <DialogClose class={buttonClass("secondary")} disabled={busy()}>
                  Cancel
                </DialogClose>
                <Button
                  variant="outline"
                  disabled={busy()}
                  onClick={() => void confirm(false)}
                >
                  Remove local copy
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
