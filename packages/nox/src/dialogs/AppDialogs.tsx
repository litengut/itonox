/** @jsxImportSource @solidjs/web */
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createEffect, createSignal, For, lazy, Loading, onSettled, Show } from "solid-js";
import { Dynamic } from "@solidjs/web";
import { useApp } from "@nox/core/context";
import type { Form } from "@nox/store/types";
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
import {
  alert,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
} from "@nox/ui/styles";
import { points } from "@nox/core/extensions";
import { NoteInfoDialog } from "@nox/properties/ui/NoteInfoDialog";
import { TagCustomizeDialog } from "@nox/properties/ui/TagCustomizeDialog";
import { AfterFirstOpen } from "@nox/ui/AfterFirstOpen";

const ThemeEditorDialog = lazy(() => import("@nox/sidebar/ui/ThemeEditorDialog"), {
  export: "ThemeEditorDialog",
});

/** Every app-level dialog: form prompts, PDF, tag customize, and the extensions' dialogs. */
export function AppDialogs() {
  const app = useApp();
  return (
    <>
      <FormDialog />
      <For each={points.dialogs.items()}>
        {(entry) => (
          <Loading fallback={null}>
            <Dynamic component={entry.component} />
          </Loading>
        )}
      </For>
      <NoteInfoDialog />
      <TagCustomizeDialog />
      <AfterFirstOpen when={!!app.editingThemeSpaceId()}>
        <ThemeEditorDialog />
      </AfterFirstOpen>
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
          id="nox-form-field"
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
            initialFocus={form.label ? "#nox-form-field" : "auto"}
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
