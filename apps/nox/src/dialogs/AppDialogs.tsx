/** @jsxImportSource @solidjs/web */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { Check } from "lucide";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import type { Form } from "@itonox/store/types";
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
import {
  alert,
  checkbox,
  checkboxIndicator,
  checkRow,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
  switchRoot,
  switchThumb,
} from "@itonox/ui/styles";
import { OneNoteExportDialog } from "@itonox/onenote-sync/ui/OneNoteExportDialog";
import { OneNoteMappingDialog } from "@itonox/onenote-sync/ui/OneNoteMappingDialog";
import { PdfExportDialog } from "@itonox/pdf/PdfExportDialog";
import { PdfImportDialog } from "@itonox/pdf/PdfImportDialog";
import { readableError } from "@itonox/ui/errors";
import { TagCustomizeDialog } from "@itonox/tags/ui/TagCustomizeDialog";
import { ThemeEditorDialog } from "@itonox/sidebar/ui/ThemeEditorDialog";
import { ComponentLibraryDialog } from "@itonox/workspace/ComponentLibrary";

/** Every app-level dialog: form prompts, Git settings, OneNote delete and export, tag customize. */
export function AppDialogs() {
  return (
    <>
      <FormDialog />
      <GitDialog />
      <DeleteOneNoteDialog />
      <OneNoteExportDialog />
      <OneNoteMappingDialog />
      <PdfExportDialog />
      <PdfImportDialog />
      <TagCustomizeDialog />
      <ThemeEditorDialog />
      <ComponentLibraryDialog />
    </>
  );
}

function FormField(props: {
  form: Form;
  value: string;
  onValue: (value: string) => void;
}) {
  let field: HTMLInputElement | undefined;
  onSettled(() => {
    field?.focus();
    field?.select();
  });
  return (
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
  );
}

function FormDialog() {
  const app = useApp();
  const [value, setValue] = createSignal("");
  const [error, setError] = createSignal("");

  // A new form always starts from its own values.
  createEffect(
    () => app.form(),
    (form) => {
      setValue(form?.value ?? "");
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
          <DialogContent
            initialFocus={form.label ? "#itonox-form-field" : "auto"}
          >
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
                  form.confirm(value());
                  app.closeForm();
                } catch (caught) {
                  setError(
                    caught instanceof Error ? caught.message : String(caught),
                  );
                }
              }}
            >
              <FormField form={form} value={value()} onValue={setValue} />
              <Show when={error()}>
                <div class={alert("danger")} role="alert">
                  {error()}
                </div>
              </Show>
              <DialogFooter>
                <DialogClose class={buttonClass("secondary")}>
                  Cancel
                </DialogClose>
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
  const [autoCommit, setAutoCommit] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal("");
  const [testing, setTesting] = createSignal(false);
  const [tested, setTested] = createSignal("");

  createEffect(
    () => app.gitForm(),
    (settings) => {
      setRemote(settings?.remote ?? "");
      setBranch(settings?.branch ?? "");
      setAutoCommit(settings?.autoCommit ?? true);
      setSaving(false);
      setError("");
      setTested("");
    },
  );

  async function test() {
    if (testing() || saving()) return;
    setTesting(true);
    setError("");
    setTested("");
    try {
      const result = await app.testGit({ remote: remote(), branch: branch() });
      setTested(result.message);
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setTesting(false);
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving()) return;
    setSaving(true);
    setError("");
    try {
      await app.saveGitSettings({
        remote: remote(),
        branch: branch(),
        autoCommit: autoCommit(),
      });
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
              When a note changed in both places, both versions are kept.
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
                onValueChange={(value) => {
                  setRemote(value);
                  setTested("");
                }}
              />
            </Field>
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Branch</FieldLabel>
              <Input
                class={fieldInput}
                value={branch()}
                required
                disabled={saving()}
                onValueChange={(value) => {
                  setBranch(value);
                  setTested("");
                }}
              />
            </Field>
            <label class="flex cursor-default items-center justify-between gap-4 text-[13px]">
              <span>
                <span class="font-medium">Commit changes automatically</span>
                <span class="m-0 block text-[11px] text-surface-muted">
                  Record edits in local Git history as you work. Sync pushes
                  them; works without a remote too.
                </span>
              </span>
              <Switch
                class={switchRoot}
                checked={autoCommit()}
                disabled={saving()}
                onCheckedChange={setAutoCommit}
              >
                <SwitchThumb class={switchThumb} />
              </Switch>
            </label>
            <Show when={error()}>
              <div class={alert("danger")} role="alert">
                {error()}
              </div>
            </Show>
            <Show when={tested() && !error()}>
              <div class={alert()} role="status">
                {tested()}
              </div>
            </Show>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                class="mr-auto"
                disabled={saving() || testing() || !remote().trim()}
                onClick={() => void test()}
              >
                {testing() ? "Testing…" : "Test connection"}
              </Button>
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
      <Show
        when={
          app.deleteOneNoteTarget()?.oneNote
            ? app.deleteOneNoteTarget()
            : undefined
        }
      >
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
                  <strong>
                    You should not delete this unless you are sure.
                  </strong>{" "}
                  Deleting a page from OneNote directly rewrites the{" "}
                  <code>.one</code> section file on SharePoint, skips OneNote’s
                  recycle bin, and is{" "}
                  <strong>permanent and irreversible</strong>.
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
