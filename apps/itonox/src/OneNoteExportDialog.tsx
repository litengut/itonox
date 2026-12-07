import { useState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import type { ItonoxBridge } from "../bridge";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Button, buttonVariants } from "./components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";

interface OneNoteExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExport: (sectionPath: string) => ReturnType<ItonoxBridge["publishDrawing"]>;
}

export function OneNoteExportDialog({
  open,
  onOpenChange,
  onExport,
}: OneNoteExportDialogProps) {
  const [oneNotePath, setOneNotePath] = useState("");
  const [oneNoteError, setOneNoteError] = useState("");
  const [oneNoteResult, setOneNoteResult] =
    useState<Awaited<ReturnType<ItonoxBridge["publishDrawing"]>>>();
  const [oneNotePublishing, setOneNotePublishing] = useState(false);

  async function submit(path: string) {
    if (oneNotePublishing) return;
    if (!path) {
      setOneNoteError("Enter a SharePoint section path.");
      return;
    }
    setOneNotePublishing(true);
    setOneNoteError("");
    setOneNotePath(path);
    try {
      setOneNoteResult(await onExport(path));
    } catch (error) {
      setOneNoteError(
        String(error).replace(
          /^Error(?: invoking remote method '[^']+': Error)?: /,
          "",
        ),
      );
    } finally {
      setOneNotePublishing(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(visible, details) => {
        if (!visible && oneNotePublishing) details.cancel();
        else {
          if (!visible) {
            setOneNoteError("");
            setOneNoteResult(undefined);
          }
          onOpenChange(visible);
        }
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Export canvas to OneNote</DialogTitle>
          <DialogDescription>
            Add the canvas as an image on the first writable page of a new
            SharePoint copy of this section.
          </DialogDescription>
        </DialogHeader>
        {oneNoteResult ? (
          <>
            <p>{oneNoteResult.name}</p>
            <DialogFooter>
              <DialogClose className={buttonVariants({ variant: "outline" })}>
                Done
              </DialogClose>
              <a
                className={buttonVariants()}
                href={oneNoteResult.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in OneNote
              </a>
            </DialogFooter>
          </>
        ) : (
          <form
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              const path = new FormData(event.currentTarget).get("sectionPath");
              void submit(String(path ?? "").trim());
            }}
          >
            <Field className="dialog-field">
              <FieldLabel>SharePoint section path</FieldLabel>
              <Input
                required
                name="sectionPath"
                defaultValue={oneNotePath}
                placeholder="/sites/Team/SiteAssets/Notebook/Section.one"
                disabled={oneNotePublishing}
              />
            </Field>
            {oneNoteError && (
              <Alert variant="destructive">
                <AlertDescription>{oneNoteError}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <DialogClose
                className={buttonVariants({ variant: "outline" })}
                disabled={oneNotePublishing}
              >
                Cancel
              </DialogClose>
              <Button type="submit" disabled={oneNotePublishing}>
                {oneNotePublishing ? "Uploading…" : "Upload copy"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
