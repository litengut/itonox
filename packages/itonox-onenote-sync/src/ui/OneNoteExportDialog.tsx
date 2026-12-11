/** @jsxImportSource @solidjs/web */
import type { AppBridge } from "@itonox/core/register";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { Button, buttonClass } from "@itonox/ui/Button";
import { alert, dialogForm, field as fieldClass, fieldInput, fieldLabel } from "@itonox/ui/styles";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";

type Result = Awaited<ReturnType<AppBridge["publishDrawing"]>>;

const [exportOpen, setExportOpen] = createSignal(false);
/** Whether the export dialog is open; the command palette opens it. */
export { exportOpen as oneNoteExportOpen, setExportOpen as setOneNoteExportOpen };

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
      open={exportOpen()}
      dismissible={!publishing()}
      onOpenChange={(open) => {
        if (!open && publishing()) return;
        if (!open) {
          setError("");
          setResult(undefined);
        }
        setExportOpen(open);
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
            <form class={dialogForm} onSubmit={submit}>
              <Field class={fieldClass}>
                <FieldLabel class={fieldLabel}>SharePoint section path</FieldLabel>
                <Input
                  id="itonox-onenote-path"
                  class={fieldInput}
                  required
                  value={path()}
                  placeholder="/sites/Team/SiteAssets/Notebook/Section.one"
                  disabled={publishing()}
                  onValueChange={setPath}
                />
              </Field>
              <Show when={error()}>
                <div class={alert("danger")} role="alert">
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
              <p class="m-0 rounded-sm bg-field px-[11px] py-[9px] wrap-anywhere">{done().name}</p>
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
