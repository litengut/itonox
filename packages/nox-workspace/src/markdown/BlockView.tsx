/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import {
  Copy,
  Ellipsis,
  Loader,
  PencilLine,
  Play,
  RotateCw,
  ShieldAlert,
} from "lucide";
import {
  createEffect,
  For,
  onCleanup,
  Show,
  untrack,
} from "solid-js";
import { PreviewContext, previewAppOf } from "@nox/core/context";
import { ServicesContext } from "@nox/core/extensions";
import { blockScope } from "@nox/interactive/blocks/fence";
import { componentsByName } from "@nox/interactive/components/library";
import { openComponentLibrary } from "@nox/interactive/components/open";
import {
  createBuild,
  createRunTrust,
} from "@nox/interactive/renderer/build";
import { listenForBlockEdit } from "@nox/interactive/renderer/blockEdit";
import { SandboxFrame } from "@nox/interactive/renderer/SandboxFrame";
import {
  clearRuntimeError,
  readDiagnostics,
} from "@nox/interactive/renderer/runtime";
import { resetBlockState } from "@nox/interactive/renderer/state";
import { approveBlock } from "@nox/interactive/blocks/approvals";
import { isTrusted, trustPending } from "@nox/interactive/renderer/trust";
import { Icon } from "@nox/ui/Icon";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@nox/ui/Menu";
import { minHeight, type BlockViewProps, type Host } from "./blockManager";

/** Renders a block's view (toolbar, review, errors, sandbox) into its element. */
export function mountBlock(host: Host, props: BlockViewProps) {
  return render(
    () => (
      <ServicesContext value={props.services}>
        <PreviewContext value={previewAppOf(props.services)}>
          <BlockView {...props} />
        </PreviewContext>
      </ServicesContext>
    ),
    host.el,
  );
}

const toolButton =
  "flex size-6 items-center justify-center rounded-sm text-fg-muted hover:bg-hover hover:text-fg";

function BlockView(props: BlockViewProps) {
  const { host } = props;
  const key = host.key;
  onCleanup(listenForBlockEdit(host.el, () => props.actions.edit(key)));
  const scope = blockScope(props.noteId, key);
  const { pendingComponents, trusted, checking, approve } = createRunTrust(
    host.runSource,
    () => isTrusted(scope, host.runSource()),
    () => approveBlock(props.noteId, key, untrack(host.runSource)),
    () => trustPending(scope, host.runSource()),
  );
  const { building, compiled, compileError } = createBuild(() => ({
    scope,
    source: host.runSource(),
    mode: "block",
    enabled: host.visible() && trusted() && !!host.runSource().trim(),
    reload: host.reload(),
  }));
  const diagnostics = () => readDiagnostics(scope);
  const stale = () => host.docSource() !== host.runSource();

  // Report compile errors to the editor, at their line in the block.
  createEffect(compileError, (error) => {
    props.onError(
      error && !error.component
        ? {
            message: error.error,
            ...(error.line !== undefined && { line: error.line }),
          }
        : error
        ? { message: error.error }
        : null,
    );
  });
  onCleanup(() => props.onError(null));

  return (
    <div
      class={[
        "group relative rounded-md",
        { "outline outline-1 outline-border": host.editing() },
      ]}
      style={{ "min-height": `${minHeight}px` }}
    >
      <div
        class={[
          "absolute z-10 flex items-center gap-0.5 rounded-md border border-border bg-surface p-0.5 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100",
          host.inline
            ? "left-0 bottom-full pointer-events-none group-hover:pointer-events-auto focus-within:pointer-events-auto"
            : "right-1 top-1",
        ]}
        role="toolbar"
        aria-label="Solid block"
      >
        <Show when={building()}>
          <Icon icon={Loader} size={13} class="spin mx-1 text-fg-faint" />
        </Show>
        <Show when={stale()}>
          <button
            type="button"
            class={toolButton}
            title="Run the edited code  ⌘↵"
            aria-label="Run"
            onClick={props.run}
          >
            <Icon icon={Play} size={13} />
          </button>
        </Show>
        <button
          type="button"
          class={toolButton}
          title="Edit code"
          aria-label="Edit"
          onClick={() => props.actions.edit(key)}
        >
          <Icon icon={PencilLine} size={13} />
        </button>
        <button
          type="button"
          class={toolButton}
          title="Reload"
          aria-label="Reload"
          onClick={() => {
            clearRuntimeError(scope);
            props.run();
          }}
        >
          <Icon icon={RotateCw} size={13} />
        </button>
        <button
          type="button"
          class={toolButton}
          title="Copy block"
          aria-label="Copy"
          onClick={() => props.actions.copy(key)}
        >
          <Icon icon={Copy} size={13} />
        </button>
        <Menu>
          <MenuTrigger
            class={toolButton}
            aria-label="More block actions"
            title="More"
          >
            <Icon icon={Ellipsis} size={14} />
          </MenuTrigger>
          <MenuContent align="end" sideOffset={6}>
            <MenuItem
              value="duplicate"
              onSelect={() => props.actions.duplicate(key)}
            >
              Duplicate block
            </MenuItem>
            <MenuItem
              value="reset"
              onSelect={() => {
                resetBlockState(props.services.notes, props.noteId, key);
                host.setReload((value) => value + 1);
              }}
            >
              Reset saved state
            </MenuItem>
            <MenuItem
              value="components"
              onSelect={() => openComponentLibrary()}
            >
              Component library…
            </MenuItem>
            <MenuSeparator />
            <MenuItem value="delete" onSelect={() => props.actions.remove(key)}>
              Delete block
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>

      <Show when={!host.runSource().trim()}>
        <div class="flex min-h-[30px] items-center px-3 text-[13px] text-fg-faint">
          Empty Solid block. Write JSX, then press ⌘↵ to run it.
        </div>
      </Show>

      <Show when={host.runSource().trim() && !trusted() && !checking()}>
        <div class="flex flex-col gap-2 rounded-md border border-border bg-surface-2 p-3 text-[13px]">
          <div class="flex items-center gap-2 font-semibold">
            <Icon icon={ShieldAlert} size={15} class="text-warning" />
            Review this block's code before it runs
          </div>
          <p class="m-0 leading-normal text-fg-muted">
            It wasn't written on this device: it may have come from Git sync or
            been edited on disk. Blocks run sandboxed and can read your notes.
          </p>
          <pre class="m-0 max-h-[340px] overflow-auto rounded-sm bg-field px-3 py-2.5 font-mono text-[12px] leading-[1.5] break-words whitespace-pre-wrap">{host.runSource()}</pre>
          <For each={pendingComponents()}>
            {(name) => (
              <>
                <span class="font-semibold">Uses the {name} component</span>
                <pre class="m-0 max-h-[340px] overflow-auto rounded-sm bg-field px-3 py-2.5 font-mono text-[12px] leading-[1.5] break-words whitespace-pre-wrap">
                  {componentsByName().get(name)?.source}
                </pre>
              </>
            )}
          </For>
          <div>
            <button
              type="button"
              class="rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-accent-fg"
              onClick={approve}
            >
              Run this code
            </button>
          </div>
        </div>
      </Show>

      <Show when={compileError()}>
        {(error) => (
          <div
            class="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger-soft p-3 text-[13px]"
            role="alert"
          >
            <div class="flex items-center gap-2 font-semibold">
              <Icon icon={ShieldAlert} size={14} class="text-danger" />
              {error().component
                ? `The ${error().component} component doesn't compile`
                : `This block doesn't compile${
                    error().line !== undefined ? ` (line ${error().line})` : ""
                  }`}
            </div>
            <pre class="m-0 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[12px] text-fg-muted">
              {error().error}
            </pre>
            <div>
              <button
                type="button"
                class="rounded-md border border-border px-2 py-0.5 text-[12px] hover:bg-hover"
                onClick={() =>
                  error().component
                    ? openComponentLibrary(error().component)
                    : props.actions.edit(key, error().line)
                }
              >
                {error().component ? "Open component" : "Edit code"}
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show when={diagnostics().runtimeError && compiled()}>
        <div
          class="mb-1 flex items-center gap-2 rounded-md border border-danger/40 bg-danger-soft px-2 py-1 text-[12px]"
          role="alert"
        >
          <Icon icon={ShieldAlert} size={13} class="flex-none text-danger" />
          <span class="min-w-0 flex-1 truncate font-mono">
            {diagnostics().runtimeError?.split("\n")[0]}
          </span>
          <button
            type="button"
            class="rounded-sm px-1.5 hover:bg-hover"
            onClick={() => clearRuntimeError(scope)}
          >
            Dismiss
          </button>
        </div>
      </Show>

      <Show when={compiled()}>
        {(current) => (
          <SandboxFrame
            noteId={props.noteId}
            blockId={key}
            scope={scope}
            code={current().code}
            css={current().css}
            components={current().components}
            properties={props.properties}
            onEdit={() => props.actions.edit(key)}
            title="Solid block"
            fit={host.inline ? "inline" : true}
            onSize={(_, width) => props.onWidth(width)}
          />
        )}
      </Show>
    </div>
  );
}
