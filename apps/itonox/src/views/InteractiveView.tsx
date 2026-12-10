/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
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
  Errored,
  For,
  onSettled,
  Show,
} from "solid-js";
import { useApp } from "../app/context";
import {
  buildNote,
  clearRuntimeError,
  readDiagnostics,
  reportRuntimeError,
  type Build,
} from "../interactive/runtime";
import { isTrusted, trustSource } from "../interactive/trust";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { NoteTags } from "./NoteTags";
import "./views.css";

type Mounted = Extract<Build, { component: unknown }>;

function ErrorPanel(props: {
  title: string;
  message: string;
  onFix: () => void;
  onReload?: () => void;
}) {
  return (
    <div class="interactive-error" role="alert">
      <div class="flex items-center gap-2 font-semibold">
        <Icon icon={ShieldAlert} size={16} class="text-danger" />
        {props.title}
      </div>
      <pre class="interactive-error-text">{props.message}</pre>
      <div class="flex gap-2">
        <Button variant="primary" size="sm" onClick={props.onFix}>
          <Icon icon={Wand} size={14} /> Fix with Claude
        </Button>
        <Show when={props.onReload}>
          <Button variant="secondary" size="sm" onClick={() => props.onReload?.()}>
            <Icon icon={RotateCw} size={14} /> Reload
          </Button>
        </Show>
      </div>
    </div>
  );
}

/** Mounts a built component; reports a successful mount. */
function Mount(props: { build: Mounted }) {
  onSettled(() => clearRuntimeError(props.build.noteId));
  return <Dynamic component={props.build.component} />;
}

function InteractivePane(props: { id: string }) {
  const app = useApp();
  const id = props.id;
  const note = () => app.notesById().get(id);
  const source = createMemo(() => note()?.interactive?.source ?? "");
  const trusted = createMemo(() => isTrusted(id, source()));
  const writes = () =>
    !!note()?.interactive?.meta.permissions?.includes("notes:write");
  const [mode, setMode] = createSignal<"run" | "source">("run");
  const [reload, setReload] = createSignal(0);
  const [build, setBuild] = createSignal<Build | null>(null);
  const [building, setBuilding] = createSignal(false);
  const diagnostics = () => readDiagnostics(id);

  let token = 0;
  createEffect(
    () => ({ source: source(), trusted: trusted(), reload: reload() }),
    ({ source, trusted }) => {
      const mine = ++token;
      if (!trusted) {
        setBuild(null);
        return;
      }
      setBuilding(true);
      buildNote(app, id, source)
        .then(
          (next) => mine === token && setBuild(next),
          (error) => mine === token && setBuild({ error: String(error) }),
        )
        .finally(() => mine === token && setBuilding(false));
    },
  );

  const mounted = () => {
    const current = build();
    return current && "component" in current ? [current] : [];
  };
  const compileError = () => {
    const current = build();
    return current && "error" in current ? current : null;
  };

  function fixWithClaude(problem: string) {
    app.setShowClaude(true);
    if (app.runningChat()) {
      app.setMessage("Claude is still answering. Try again when it finishes.");
      return;
    }
    void app.send({
      text: `The interactive note “${note()?.title ?? "Untitled"}” shows this error. Read it with read_interactive_note, fix the code, and check the result.\n\n${problem}`,
      attachments: [],
      effort: "",
    });
  }

  return (
    <div class="note-view interactive-view">
      <div class="markdown-toolbar">
        <span class="markdown-toolbar-title">{note()?.title || "Untitled"}</span>
        <Show when={note()}>
          {(current) => (
            <NoteTags note={current()} class="note-toolbar-tags" />
          )}
        </Show>
        <Show when={building()}>
          <Icon icon={Loader} size={14} class="spin text-fg-faint" label="Building" />
        </Show>
        <Show when={writes()}>
          <span
            class="interactive-badge"
            title="This note's code can change titles, tags and Markdown of your notes."
          >
            <Icon icon={PencilLine} size={12} /> Can edit notes
          </span>
        </Show>
        <SegmentedControl
          class="markdown-mode"
          aria-label="Interactive note mode"
          value={mode()}
          onValueChange={(value: string | null) =>
            setMode(value === "source" ? "source" : "run")
          }
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="run">Run</SegmentedControlItem>
          <SegmentedControlItem value="source">Source</SegmentedControlItem>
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

      <Show when={mode() === "source"}>
        <pre class="interactive-source scroll-on-move">{source()}</pre>
      </Show>

      <div
        class="interactive-stage scroll-on-move"
        data-interactive-root={id}
        hidden={mode() === "source"}
      >
        <Show when={!trusted()}>
          <div class="interactive-review">
            <div class="flex items-center gap-2 text-[15px] font-semibold">
              <Icon icon={ShieldAlert} size={17} class="text-warning" />
              Review this note's code before it runs
            </div>
            <p class="m-0 text-[13px] leading-normal text-fg-muted">
              This code wasn't written by Claude on this device. It may have come
              from Git sync or been edited on disk. Interactive notes run inside
              Itonox and can read your notes
              {writes() ? ", and this one asks to change them" : ""}. Run it only
              if you trust it.
            </p>
            <div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => trustSource(id, source())}
              >
                Run this code
              </Button>
            </div>
            <pre class="interactive-error-text">{source()}</pre>
          </div>
        </Show>

        <Show when={compileError()}>
          {(error) => (
            <ErrorPanel
              title="The component doesn't compile"
              message={error().error}
              onFix={() => fixWithClaude(error().error)}
            />
          )}
        </Show>

        <Show when={diagnostics().runtimeError && mounted().length}>
          <div class="interactive-runtime-error" role="alert">
            <Icon icon={ShieldAlert} size={14} class="flex-none text-danger" />
            <span class="min-w-0 flex-1 truncate">
              {diagnostics().runtimeError?.split("\n")[0]}
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => fixWithClaude(diagnostics().runtimeError ?? "")}
            >
              Fix with Claude
            </Button>
            <Button variant="ghost" size="xs" onClick={() => clearRuntimeError(id)}>
              Dismiss
            </Button>
          </div>
        </Show>

        <For each={mounted()}>
          {(current) => (
            <>
              <style>{current.css}</style>
              <Errored
                fallback={(error, reset) => {
                  const message = () => {
                    const value = error();
                    return value instanceof Error
                      ? `${value.name}: ${value.message}`
                      : String(value);
                  };
                  queueMicrotask(() => reportRuntimeError(id, error()));
                  return (
                    <ErrorPanel
                      title="The component stopped with an error"
                      message={readDiagnostics(id).runtimeError ?? message()}
                      onFix={() =>
                        fixWithClaude(readDiagnostics(id).runtimeError ?? message())
                      }
                      onReload={() => {
                        reset();
                        setReload((value) => value + 1);
                      }}
                    />
                  );
                }}
              >
                <Mount build={current} />
              </Errored>
            </>
          )}
        </For>
      </div>
    </div>
  );
}

/** The open interactive note, mounted while it is the active note. */
export function InteractiveView(props: { active: boolean }) {
  const app = useApp();
  const activeId = createMemo(() => {
    const note = app.activeNote();
    return props.active && note?.kind === "interactive" ? note.id : undefined;
  });
  return (
    <For each={activeId() ? [activeId()!] : []}>
      {(id) => <InteractivePane id={id} />}
    </For>
  );
}
