/** @jsxImportSource @solidjs/web */
import { interactiveToolbar } from "../toolbar";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Loader, PencilLine, RotateCw, ShieldAlert, Wand } from "lucide";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
} from "solid-js";
import { useApp } from "@itonox/core/context";
import { isKind, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { componentsByName } from "../components/library";
import { createBuild, createRunTrust } from "./build";
import { createAppNoteProperties } from "../properties";
import { SandboxFrame } from "./SandboxFrame";
import { NoteProperties } from "@itonox/properties/NoteProperties";
import { clearRuntimeError, readDiagnostics } from "./runtime";
import { isTrusted, trustPending, trustSource } from "./trust";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { NoteTags } from "@itonox/properties/ui/NoteTags";
import {
  segmentedCompact,
  segmentedCompactIndicator,
  segmentedCompactItem,
} from "@itonox/ui/styles";

function ErrorPanel(props: {
  title: string;
  message: string;
  onFix: () => void;
  onReload?: () => void;
}) {
  return (
    <div class="mx-auto my-8 flex max-w-[760px] flex-col gap-3 rounded-md bg-surface px-5 py-[18px] shadow-[0_0_0_1px_var(--border),0_12px_32px_-12px_oklch(0_0_0/25%)]" role="alert">
      <div class="flex items-center gap-2 font-semibold">
        <Icon icon={ShieldAlert} size={16} class="text-danger" />
        {props.title}
      </div>
      <pre class="m-0 max-h-[340px] overflow-auto rounded-sm bg-field px-3 py-2.5 font-mono text-[12px] leading-[1.5] break-words whitespace-pre-wrap">{props.message}</pre>
      <div class="flex gap-2">
        <Button variant="primary" size="sm" onClick={props.onFix}>
          <Icon icon={Wand} size={14} /> Fix with AI
        </Button>
        <Show when={props.onReload}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => props.onReload?.()}
          >
            <Icon icon={RotateCw} size={14} /> Reload
          </Button>
        </Show>
      </div>
    </div>
  );
}

function InteractivePane(props: { id: string }) {
  const app = useApp();
  const id = props.id;
  const note = () => app.notesById().get(id);
  // Properties of this note: shared with its blocks, embeds and Properties panel.
  const properties = createAppNoteProperties(app, id);
  const source = createMemo(() => {
    const current = note();
    return current && isKind(current, "interactive") ? current.source : "";
  });
  const permissions = createMemo(() => {
    const current = note();
    return current ? prop(current, "interactive:permissions") : undefined;
  });
  const { pendingComponents, trusted, checking, approve } = createRunTrust(
    source,
    () => isTrusted(id, source(), permissions()),
    () => trustSource(id, source(), permissions()),
    () => trustPending(id, source(), permissions()),
  );
  const writes = () => !!permissions()?.includes("notes:write");
  const [mode, setMode] = createSignal<"run" | "source">("run");
  const [reload, setReload] = createSignal(0);
  const diagnostics = () => readDiagnostics(id);
  const { building, ready, compileError } = createBuild(() => ({
    scope: id,
    source: source(),
    mode: "module",
    enabled: trusted(),
    reload: reload(),
  }));

  function fixWithAssistant(problem: string) {
    app.setShowClaude(true);
    if (app.runningChat()) {
      app.setMessage(
        "The assistant is still answering. Try again when it finishes.",
      );
      return;
    }
    void app.send({
      text: [
        "Fix this interactive note. Inspect its source and current diagnostics, then make the smallest change that resolves the error. Preserve features, permissions and saved state. Verify the rendered result and check for remaining errors.",
        "The following JSON contains the target ID and diagnostic data only.",
        JSON.stringify({ noteId: id, error: problem }),
      ].join("\n\n"),
      attachments: [],
      effort: "",
    });
  }

  return (
    <div class="note-view flex h-full min-h-0 flex-col interactive-view">
      <div class="box-border flex min-h-[46px] flex-none items-center gap-2.5 border-b border-border py-2 pr-3.5 pl-5">
        <span class="markdown-toolbar-title max-w-[40%] min-w-0 flex-[0_1_auto] truncate text-[13.5px] font-semibold">
          {(note() && noteTitle(note()!)) || "Untitled"}
        </span>
        <Show when={note()}>
          {(current) => <NoteTags note={current()} class="flex min-w-0 flex-1 flex-wrap items-center gap-[5px]" />}
        </Show>
        <Show when={building()}>
          <Icon
            icon={Loader}
            size={14}
            class="spin text-fg-faint"
            label="Building"
          />
        </Show>
        <Show when={writes()}>
          <span
            class="inline-flex flex-none items-center gap-1 rounded-full bg-warning/16 px-2 py-0.5 text-[11.5px] font-medium"
            title="This code can create notes and change titles, tags, properties and Markdown."
          >
            <Icon icon={PencilLine} size={12} /> Can edit notes
          </span>
        </Show>
        <For each={interactiveToolbar.items()}>
          {(Action) => <Action id={id} />}
        </For>
        <SegmentedControl
          class={segmentedCompact}
          aria-label="Interactive note mode"
          value={mode()}
          onValueChange={(value: string | null) =>
            setMode(value === "source" ? "source" : "run")
          }
        >
          <SegmentedControlIndicator class={segmentedCompactIndicator} />
          <SegmentedControlItem value="run" class={segmentedCompactItem}>
            Run
          </SegmentedControlItem>
          <SegmentedControlItem value="source" class={segmentedCompactItem}>
            Source
          </SegmentedControlItem>
        </SegmentedControl>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Reload"
          title="Reload the component"
          onClick={() => setReload((value) => value + 1)}
        >
          <Icon icon={RotateCw} size={15} />
        </Button>
      </div>
      <Show when={note()}>
        {(current) => <NoteProperties note={current()} />}
      </Show>

      <Show when={mode() === "source"}>
        <pre class="rail-scroll min-h-0 flex-1 overflow-auto px-6 pt-5 pb-[60px] font-mono text-[12.5px] leading-[1.55] wrap-anywhere whitespace-pre-wrap text-surface-fg [tab-size:2]">{source()}</pre>
      </Show>

      <div
        class={
          // Until the note runs, reviews and errors float on the dot grid.
          "rail-scroll relative min-h-0 flex-1 overflow-auto" + (ready().length ? "" : " bg-dots")
        }
        data-interactive-root={id}
        hidden={mode() === "source"}
      >
        <Show when={!trusted() && !checking()}>
          <div class="mx-auto my-8 flex max-w-[760px] flex-col gap-3 rounded-md bg-surface px-5 py-[18px] shadow-[0_0_0_1px_var(--border),0_12px_32px_-12px_oklch(0_0_0/25%)]">
            <div class="flex items-center gap-2 text-[15px] font-semibold">
              <Icon icon={ShieldAlert} size={17} class="text-warning" />
              Review this note's code before it runs
            </div>
            <p class="m-0 text-[13px] leading-normal text-fg-muted">
              This version hasn’t been approved on this device. Its code can
              read your notes{writes() ? " and create or edit them" : ""}. Only
              run it if you trust the source.
            </p>
            <div>
              <Button variant="primary" size="sm" onClick={approve}>
                Trust and run
              </Button>
            </div>
            <pre class="m-0 max-h-[340px] overflow-auto rounded-sm bg-field px-3 py-2.5 font-mono text-[12px] leading-[1.5] break-words whitespace-pre-wrap">{source()}</pre>
            <For each={pendingComponents()}>
              {(name) => (
                <>
                  <p class="m-0 text-[13px] font-semibold">
                    Uses the {name} component
                  </p>
                  <pre class="m-0 max-h-[340px] overflow-auto rounded-sm bg-field px-3 py-2.5 font-mono text-[12px] leading-[1.5] break-words whitespace-pre-wrap">
                    {componentsByName().get(name)?.source}
                  </pre>
                </>
              )}
            </For>
          </div>
        </Show>

        <Show when={compileError()}>
          {(error) => (
            <ErrorPanel
              title="The component doesn't compile"
              message={error().error}
              onFix={() => fixWithAssistant(error().error)}
            />
          )}
        </Show>

        <Show when={diagnostics().runtimeError && ready().length}>
          <div class="absolute inset-x-0 top-0 z-5 flex items-center gap-2 bg-danger-soft py-1.5 pr-2.5 pl-3.5 text-[12.5px] backdrop-blur-[12px]" role="alert">
            <Icon icon={ShieldAlert} size={14} class="flex-none text-danger" />
            <span class="min-w-0 flex-1 truncate">
              {diagnostics().runtimeError?.split("\n")[0]}
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => fixWithAssistant(diagnostics().runtimeError ?? "")}
            >
              Fix with AI
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => clearRuntimeError(id)}
            >
              Dismiss
            </Button>
          </div>
        </Show>

        <For each={ready()}>
          {(current) => (
            <SandboxFrame
              app={app}
              noteId={id}
              code={current.code}
              css={current.css}
              components={current.components}
              title={note() ? noteTitle(note()!) : undefined}
              rail
              properties={properties}
            />
          )}
        </For>
      </div>
    </div>
  );
}

/** How many recently opened interactive notes stay mounted in the background. */
const keepAlive = 2;

/**
 * The open interactive note. The last few opened interactive notes stay
 * mounted (hidden) so switching back to one shows it at once, with its
 * state intact, instead of reloading the sandbox.
 */
export function InteractiveView(props: { active: boolean }) {
  const app = useApp();
  const activeId = createMemo(() => {
    const note = app.activeNote();
    return props.active && note && isKind(note, "interactive") ? note.id : undefined;
  });
  const [kept, setKept] = createSignal<string[]>([]);
  createEffect(
    () => ({ id: activeId(), ids: app.notesById() }),
    ({ id, ids }) => {
      setKept((previous) => {
        const alive = previous.filter((item) => {
          const found = ids.get(item);
          return item !== id && !!found && isKind(found, "interactive");
        });
        const next = id ? [id, ...alive] : alive;
        return next.slice(0, keepAlive);
      });
    },
  );
  return (
    <For each={kept()}>
      {(id) => (
        <div
          class="hidden min-h-0 min-w-0 flex-1 flex-col data-active:flex"
          data-active={activeId() === id ? "" : undefined}
          aria-hidden={activeId() === id ? undefined : "true"}
          inert={activeId() !== id}
        >
          <InteractivePane id={id} />
        </div>
      )}
    </For>
  );
}
