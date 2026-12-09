/** @jsxImportSource @solidjs/web */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Check } from "lucide";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { useApp } from "../app/context";
import type { Form } from "../app/types";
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
import { Icon } from "../ui/Icon";
import {
  alert,
  checkbox,
  checkboxIndicator,
  checkRow,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
} from "../ui/styles";
import { OneNoteExportDialog } from "./OneNoteExportDialog";
import { PdfExportDialog } from "./PdfExportDialog";
import { TagCustomizeDialog } from "./TagCustomizeDialog";

/** Strips Electron's "Error invoking remote method" wrapper. */
export function readableError(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(
    /^(?:Error: )?Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );
}

/** Every app-level dialog: form prompts, Git settings, OneNote delete and export, tag customize. */
export function AppDialogs() {
  return (
    <>
      <FormDialog />
      <GitDialog />
      <DeleteOneNoteDialog />
      <OneNoteExportDialog />
      <PdfExportDialog />
      <TagCustomizeDialog />
    </>
  );
}

function FormFields(props: {
  form: Form;
  value: string;
  onValue: (value: string) => void;
  columns: number;
  onColumns: (columns: number) => void;
  crop: string;
  onCrop: (crop: string) => void;
}) {
  let field: HTMLInputElement | undefined;
  onSettled(() => {
    field?.focus();
    field?.select();
  });
  return (
    <>
      <Show when={props.form.label}>
        <Field class={fieldClass}>
          <FieldLabel class={fieldLabel}>{props.form.label}</FieldLabel>
          <Input
            ref={(el: HTMLInputElement) => (field = el)}
            id="itonox-form-field"
            class={fieldInput}
            value={props.value}
            onValueChange={props.onValue}
          />
        </Field>
      </Show>
      <Show when={props.form.columns}>
        <Field class={fieldClass}>
          <FieldLabel class={fieldLabel}>Columns</FieldLabel>
          <Input
            class={fieldInput}
            type="number"
            min={1}
            max={10}
            required
            value={String(props.columns)}
            onValueChange={(value) => props.onColumns(Number(value))}
          />
        </Field>
        <Field class={fieldClass}>
          <FieldLabel class={fieldLabel}>
            Crop to PDF coordinates (optional)
          </FieldLabel>
          <Input
            class={fieldInput}
            placeholder="left, bottom, right, top"
            value={props.crop}
            onValueChange={props.onCrop}
          />
        </Field>
      </Show>
    </>
  );
}

function FormDialog() {
  const app = useApp();
  const [value, setValue] = createSignal("");
  const [columns, setColumns] = createSignal(1);
  const [crop, setCrop] = createSignal("");
  const [error, setError] = createSignal("");

  // A new form always starts from its own values.
  createEffect(
    () => app.form(),
    (form) => {
      setValue(form?.value ?? "");
      setColumns(1);
      setCrop("");
      setError("");
    },
  );

  return (
    <Dialog
      open={!!app.form()}
      onOpenChange={(open) => {
        if (open) return;
        app.form()?.cancel?.();
        app.closeForm();
      }}
    >
      <Show when={app.form()} keyed>
        {(form) => (
          <DialogContent initialFocus={form.label ? "#itonox-form-field" : "auto"}>
            <DialogHeader>
              <DialogTitle>{form.title}</DialogTitle>
              <Show when={form.detail}>
                <DialogDescription>{form.detail}</DialogDescription>
              </Show>
            </DialogHeader>
            <form
              class={dialogForm}
              onSubmit={(event) => {
                event.preventDefault();
                try {
                  form.confirm(value(), columns(), crop());
                  app.closeForm();
                } catch (caught) {
                  setError(
                    caught instanceof Error ? caught.message : String(caught),
                  );
                }
              }}
            >
              <FormFields
                form={form}
                value={value()}
                onValue={setValue}
                columns={columns()}
                onColumns={setColumns}
                crop={crop()}
                onCrop={setCrop}
              />
              <Show when={error()}>
                <div class={alert("danger")} role="alert">
                  {error()}
                </div>
              </Show>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")}>Cancel</DialogClose>
                <Button
                  type="submit"
                  variant={form.destructive ? "destructive" : "primary"}
                >
                  {form.confirmLabel ?? form.title.split(" ")[0]}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}

function GitDialog() {
  const app = useApp();
  const [remote, setRemote] = createSignal("");
  const [branch, setBranch] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal("");

  createEffect(
    () => app.gitForm(),
    (settings) => {
      setRemote(settings?.remote ?? "");
      setBranch(settings?.branch ?? "");
      setSaving(false);
      setError("");
    },
  );

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving()) return;
    setSaving(true);
    setError("");
    try {
      await app.saveGitSettings({ remote: remote(), branch: branch() });
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={!!app.gitForm()}
      onOpenChange={(open) => {
        if (!open && !saving()) app.closeGitSettings();
      }}
      dismissible={!saving()}
    >
      <Show when={app.gitForm()}>
        <DialogContent initialFocus="#itonox-git-remote">
          <DialogHeader>
            <DialogTitle>Git sync</DialogTitle>
            <DialogDescription>
              Use a dedicated Git branch. Sync sends your note files, including
              embedded files and saved Claude conversations, to this remote.
            </DialogDescription>
          </DialogHeader>
          <form class={dialogForm} onSubmit={save}>
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Remote repository</FieldLabel>
              <Input
                id="itonox-git-remote"
                class={fieldInput}
                value={remote()}
                placeholder="git@host:account/notes.git"
                disabled={saving()}
                onValueChange={setRemote}
              />
            </Field>
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Branch</FieldLabel>
              <Input
                class={fieldInput}
                value={branch()}
                required
                disabled={saving()}
                onValueChange={setBranch}
              />
            </Field>
            <Show when={error()}>
              <div class={alert("danger")} role="alert">
                {error()}
              </div>
            </Show>
            <DialogFooter>
              <DialogClose class={buttonClass("secondary")} disabled={saving()}>
                Cancel
              </DialogClose>
              <Button type="submit" variant="primary" disabled={saving()}>
                {saving() ? "Saving…" : "Save settings"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Show>
    </Dialog>
  );
}

function DeleteOneNoteDialog() {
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
