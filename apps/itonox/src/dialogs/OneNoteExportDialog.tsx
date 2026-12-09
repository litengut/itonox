/** @jsxImportSource @solidjs/web */
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, Show } from "solid-js";
import { useApp } from "../app/context";
import { Button, buttonClass } from "../ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/Dialog";

type Result = Awaited<ReturnType<Window["itonox"]["publishDrawing"]>>;

/** Publishes the open canvas as an image into a SharePoint section copy. */
export function OneNoteExportDialog() {
  const app = useApp();
  const [path, setPath] = createSignal("");
  const [error, setError] = createSignal("");
  const [result, setResult] = createSignal<Result>();
  const [publishing, setPublishing] = createSignal(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (publishing()) return;
    const section = path().trim();
    if (!section) {
      setError("Enter a SharePoint section path.");
      return;
    }
    setPublishing(true);
    setError("");
    try {
      setResult(await app.exportDrawingToOneNote(section));
    } catch (caught) {
      setError(
        String(caught).replace(
          /^Error(?: invoking remote method '[^']+': Error)?: /,
          "",
        ),
      );
    } finally {
      setPublishing(false);
    }
  }

  return (
    <Dialog
      open={app.oneNoteExportOpen()}
      dismissible={!publishing()}
      onOpenChange={(open) => {
        if (!open && publishing()) return;
        if (!open) {
          setError("");
          setResult(undefined);
        }
        app.setOneNoteExportOpen(open);
      }}
    >
      <DialogContent initialFocus="#itonox-onenote-path">
        <DialogHeader>
          <DialogTitle>Export canvas to OneNote</DialogTitle>
          <DialogDescription>
            Add the canvas as an image on the first writable page of a new
            SharePoint copy of this section.
          </DialogDescription>
        </DialogHeader>
        <Show
          when={result()}
          fallback={
            <form class="dialog-form" onSubmit={submit}>
              <Field class="field">
                <FieldLabel class="field-label">SharePoint section path</FieldLabel>
                <Input
                  id="itonox-onenote-path"
                  class="field-input"
                  required
                  value={path()}
                  placeholder="/sites/Team/SiteAssets/Notebook/Section.one"
                  disabled={publishing()}
                  onValueChange={setPath}
                />
              </Field>
              <Show when={error()}>
                <div class="alert alert-danger" role="alert">
                  {error()}
                </div>
              </Show>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")} disabled={publishing()}>
                  Cancel
                </DialogClose>
                <Button type="submit" variant="primary" disabled={publishing()}>
                  {publishing() ? "Uploading…" : "Upload copy"}
                </Button>
              </DialogFooter>
            </form>
          }
        >
          {(done) => (
            <>
              <p class="dialog-result">{done().name}</p>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")}>Done</DialogClose>
                <a
                  class={buttonClass("primary")}
                  href={done().href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in OneNote
                </a>
              </DialogFooter>
            </>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  );
}
