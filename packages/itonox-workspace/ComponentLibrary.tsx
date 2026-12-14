/** @jsxImportSource @solidjs/web */
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";
import { EditorView, keymap } from "@codemirror/view";
import { Blocks, Component, Plus, Trash2, X } from "lucide";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import { useApp } from "@itonox/core/context";
import {
  componentList,
  componentsByName,
  removeComponent,
  saveComponent,
} from "@itonox/interactive/components/library";
import {
  componentNameProblem,
  componentStarter,
  findComponentUsages,
  type ComponentProp,
} from "@itonox/interactive/components/model";
import {
  closeComponentLibrary,
  componentLibraryRequest,
} from "@itonox/interactive/components/open";
import { Button, buttonClass } from "@itonox/ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";
import { readableError } from "@itonox/ui/errors";
import { Icon } from "@itonox/ui/Icon";
import { alert, fieldInput, fieldLabel } from "@itonox/ui/styles";

/** A small JSX editor for a component's source. */
function SourceEditor(props: {
  value: string;
  onChange: (value: string) => void;
}) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  let current = props.value;
  onSettled(() => {
    view = new EditorView({
      parent: host,
      doc: props.value,
      extensions: [
        history(),
        javascript({ jsx: true }),
        syntaxHighlighting(defaultHighlightStyle),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Component source" }),
        keymap.of([indentWithTab, ...historyKeymap, ...defaultKeymap]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          current = update.state.doc.toString();
          props.onChange(current);
        }),
      ],
    });
    return () => view?.destroy();
  });
  createEffect(
    () => props.value,
    (value) => {
      if (!view || value === current) return;
      current = value;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value },
      });
    },
  );
  return (
    <div
      ref={host}
      class="min-h-[180px] overflow-auto rounded-md border border-border bg-field font-mono text-[12.5px] [&_.cm-editor]:min-h-[180px] [&_.cm-editor.cm-focused]:outline-none"
    />
  );
}

function PropRow(props: {
  prop: ComponentProp;
  onChange: (prop: ComponentProp) => void;
  onRemove: () => void;
}) {
  const input = (
    key: keyof ComponentProp,
    placeholder: string,
    width: string,
  ) => (
    <input
      class={`${fieldInput} ${width} min-w-0 py-1 text-[12px]`}
      placeholder={placeholder}
      aria-label={`Prop ${key}`}
      value={props.prop[key] ?? ""}
      onInput={(event) =>
        props.onChange({ ...props.prop, [key]: event.currentTarget.value })
      }
    />
  );
  return (
    <div class="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
      {input("name", "name", "w-28")}
      {input("type", "type", "w-20")}
      {input("default", "default", "w-24")}
      {input("description", "description", "flex-1")}
      <button
        type="button"
        class="flex size-7 flex-none items-center justify-center rounded-sm text-fg-muted hover:bg-hover"
        aria-label="Remove prop"
        onClick={props.onRemove}
      >
        <Icon icon={X} size={13} />
      </button>
    </div>
  );
}

/**
 * The component library: reusable Solid components that `solid` blocks and
 * interactive notes use by name. Edits apply to every use.
 */
export function ComponentLibraryDialog() {
  const app = useApp();
  const open = () => !!componentLibraryRequest();
  const [selected, setSelected] = createSignal<string | null>(null);
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [props, setProps] = createSignal<ComponentProp[]>([]);
  const [source, setSource] = createSignal("");
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);

  const load = (componentName: string | null) => {
    const component = componentName
      ? componentsByName().get(componentName)
      : undefined;
    setSelected(component?.name ?? null);
    setName(component?.name ?? "");
    setDescription(component?.meta.description ?? "");
    setProps(component?.meta.props ?? []);
    setSource(component?.source ?? componentStarter("MyComponent"));
    setError("");
  };

  createEffect(componentLibraryRequest, (request) => {
    if (!request) return;
    load(request.name ?? componentList()[0]?.name ?? null);
  });

  const usages = createMemo(() => {
    const current = selected();
    return current
      ? findComponentUsages(current, app.notes(), componentList())
      : [];
  });
  const nameProblem = () => (name() ? componentNameProblem(name()) : null);

  async function save() {
    if (saving()) return;
    setSaving(true);
    setError("");
    try {
      const saved = await saveComponent(
        {
          name: name().trim(),
          source: source(),
          meta: {
            ...(description().trim() && { description: description().trim() }),
            ...(props().some((prop) => prop.name.trim()) && {
              props: props()
                .filter((prop) => prop.name.trim())
                .map(
                  (prop) =>
                    Object.fromEntries(
                      Object.entries(prop)
                        .map(([key, value]) => [key, value?.trim()])
                        .filter(([, value]) => value),
                    ) as ComponentProp,
                ),
            }),
          },
        },
        selected() ?? undefined,
      );
      setSelected(saved.name);
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const current = selected();
    if (!current) return;
    const count = usages().length;
    if (
      count &&
      !window.confirm(
        `${current} is used in ${count} ${
          count === 1 ? "place" : "places"
        }. Delete it anyway?`,
      )
    )
      return;
    try {
      await removeComponent(current);
      load(componentList()[0]?.name ?? null);
    } catch (caught) {
      setError(readableError(caught));
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        if (!next) closeComponentLibrary();
      }}
    >
      <DialogContent class="w-[min(920px,calc(100vw-32px))] gap-3">
        <DialogHeader>
          <DialogTitle>Component library</DialogTitle>
          <DialogDescription>
            Reusable Solid components. Use one by name in a Solid block or an
            interactive note, like {"<ProgressBar value={3} />"}. Editing a
            component updates every use.
          </DialogDescription>
        </DialogHeader>
        <div class="flex min-h-0 flex-col gap-3 sm:flex-row">
          <nav
            class="flex flex-none flex-row gap-1 overflow-x-auto sm:w-48 sm:flex-col sm:overflow-visible"
            aria-label="Components"
          >
            <For each={componentList()}>
              {(component) => (
                <button
                  type="button"
                  class={[
                    "flex flex-none items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover",
                    { "bg-active font-medium": selected() === component.name },
                  ]}
                  onClick={() => load(component.name)}
                >
                  <Icon
                    icon={Component}
                    size={14}
                    class="flex-none text-fg-muted"
                  />
                  <span class="truncate">{component.name}</span>
                </button>
              )}
            </For>
            <button
              type="button"
              class={[
                "flex flex-none items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-fg-muted hover:bg-hover",
                { "bg-active": selected() === null },
              ]}
              onClick={() => load(null)}
            >
              <Icon icon={Plus} size={14} />
              New component
            </button>
          </nav>

          <form
            class="flex min-w-0 flex-1 flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div class="flex flex-col gap-3 sm:flex-row">
              <label class="flex flex-col gap-1.5 sm:w-56">
                <span class={fieldLabel}>Name</span>
                <input
                  class={fieldInput}
                  value={name()}
                  placeholder="ProgressBar"
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              </label>
              <label class="flex flex-1 flex-col gap-1.5">
                <span class={fieldLabel}>Description</span>
                <input
                  class={fieldInput}
                  value={description()}
                  placeholder="What it shows or does"
                  onInput={(event) => setDescription(event.currentTarget.value)}
                />
              </label>
            </div>
            <Show when={nameProblem()}>
              {(problem) => (
                <div class="text-[12px] text-danger">{problem()}</div>
              )}
            </Show>

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between">
                <span class={fieldLabel}>Props</span>
                <button
                  type="button"
                  class="flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[12px] text-fg-muted hover:bg-hover"
                  onClick={() => setProps((list) => [...list, { name: "" }])}
                >
                  <Icon icon={Plus} size={12} /> Add prop
                </button>
              </div>
              <For each={props()}>
                {(prop, index) => (
                  <PropRow
                    prop={prop}
                    onChange={(next) =>
                      setProps((list) =>
                        list.map((item, at) => (at === index() ? next : item)),
                      )
                    }
                    onRemove={() =>
                      setProps((list) => list.filter((_, at) => at !== index()))
                    }
                  />
                )}
              </For>
            </div>

            <div class="flex flex-col gap-1.5">
              <span class={fieldLabel}>Source (index.jsx)</span>
              <SourceEditor value={source()} onChange={setSource} />
            </div>

            <Show when={selected()}>
              <div class="flex flex-col gap-1">
                <span class={fieldLabel}>
                  {usages().length
                    ? `Used in ${usages().length} ${
                        usages().length === 1 ? "place" : "places"
                      }`
                    : "Not used yet"}
                </span>
                <div class="flex flex-wrap gap-1">
                  <For each={usages()}>
                    {(usage) => (
                      <button
                        type="button"
                        class="flex items-center gap-1 rounded-sm border border-border px-1.5 py-0.5 text-[12px] hover:bg-hover"
                        onClick={() => {
                          if (usage.kind === "component") load(usage.noteId);
                          else {
                            app.open(usage.noteId);
                            closeComponentLibrary();
                          }
                        }}
                      >
                        <Icon
                          icon={usage.kind === "component" ? Component : Blocks}
                          size={12}
                          class="text-fg-muted"
                        />
                        {usage.title || "Untitled"}
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={error()}>
              <div class={alert("danger")} role="alert">
                {error()}
              </div>
            </Show>

            <footer class="flex items-center gap-2 pt-1">
              <Show when={selected()}>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void remove()}
                >
                  <Icon icon={Trash2} size={14} /> Delete
                </Button>
              </Show>
              <span class="flex-1" />
              <DialogClose class={buttonClass("secondary")}>Close</DialogClose>
              <Button
                type="submit"
                variant="primary"
                disabled={saving() || !name() || !!nameProblem()}
              >
                {selected() ? "Save" : "Create"}
              </Button>
            </footer>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
