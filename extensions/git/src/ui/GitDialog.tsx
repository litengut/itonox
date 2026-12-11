/** @jsxImportSource @solidjs/web */
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createEffect, createSignal, Show } from "solid-js";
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
import { readableError } from "@itonox/ui/errors";
import {
  alert,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
  switchRoot,
  switchThumb,
} from "@itonox/ui/styles";
import type { GitState } from "../state";

/** Remote, branch and automatic commits. */
export function GitDialog(props: { state: GitState }) {
  const git = props.state;
  const [remote, setRemote] = createSignal("");
  const [branch, setBranch] = createSignal("");
  const [autoCommit, setAutoCommit] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal("");
  const [testing, setTesting] = createSignal(false);
  const [tested, setTested] = createSignal("");

  createEffect(
    () => git.form(),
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
      const result = await git.test({ remote: remote(), branch: branch() });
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
      await git.saveSettings({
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
      open={!!git.form()}
      onOpenChange={(open) => {
        if (!open && !saving()) git.closeSettings();
      }}
      dismissible={!saving()}
    >
      <Show when={git.form()}>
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
