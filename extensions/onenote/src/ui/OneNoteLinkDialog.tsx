/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { Button, buttonClass } from "@nox/ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nox/ui/Dialog";
import { dialogForm } from "@nox/ui/styles";

const [failed, setFailed] = createSignal<{ reason: string; url: string } | null>(null);

/** Says why a OneNote link can't be opened here and offers its web page. */
export function offerOneNoteInBrowser(reason: string, url: string) {
  setFailed({ reason, url });
}

export function closeOneNoteLinkDialog() {
  setFailed(null);
}

export const oneNoteLinkDialogOpen = () => !!failed();

export function OneNoteLinkDialog() {
  return (
    <Dialog
      open={!!failed()}
      onOpenChange={(open) => {
        if (!open) closeOneNoteLinkDialog();
      }}
    >
      <Show when={failed()}>
        {(link) => (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nox can’t open this OneNote link</DialogTitle>
              <DialogDescription>
                {link().reason} You can open it on {URL.parse(link().url)?.host} instead.
              </DialogDescription>
            </DialogHeader>
            <div class={dialogForm}>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")}>Cancel</DialogClose>
                <Button
                  variant="primary"
                  onClick={() => {
                    // The main process hands https links to the default browser.
                    window.open(link().url, "_blank", "noopener,noreferrer");
                    closeOneNoteLinkDialog();
                  }}
                >
                  Open in browser
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
