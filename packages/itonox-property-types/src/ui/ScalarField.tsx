/** @jsxImportSource @solidjs/web */
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Input } from "@ui-sdk/solid/input";
import { Check, ExternalLink } from "lucide";
import { createSignal, Show } from "solid-js";
import type { Scalar } from "@itonox/core/properties";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { checkbox, checkboxIndicator } from "@itonox/ui/styles";
import { parseInput, scalarInputText, type ScalarKind } from "../scalars";
import { propertyHover, propertyIconButton, propertyInput } from "../styles";

/** A one-line field that commits on Enter or blur and reverts on Escape. */
export function ScalarField(props: {
  kind: ScalarKind;
  value: Scalar | undefined;
  label: string;
  autofocus?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onCommit: (value: Scalar | undefined) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const [error, setError] = createSignal("");
  const text = () => draft() ?? scalarInputText(props.value);
  let cancelBlur = false;

  const commit = (input?: EventTarget | null) => {
    const current = draft();
    if (current === null) return true;
    // A date input reports "" while only part of the date is typed; that
    // must not read as clearing the value.
    if (
      input instanceof HTMLInputElement &&
      input.type === "date" &&
      input.validity.badInput
    ) {
      setError("Enter a full date");
      return false;
    }
    const parsed = parseInput(props.kind, current);
    if (!parsed.ok) {
      setError(parsed.error);
      return false;
    }
    setDraft(null);
    setError("");
    if (parsed.value !== props.value) props.onCommit(parsed.value);
    return true;
  };
  const cancel = () => {
    setDraft(null);
    setError("");
    props.onCancel?.();
  };

  const check = () => (
    <Checkbox
      class={cn(checkbox, "mx-1.5 my-1")}
      aria-label={props.label}
      checked={props.value === true}
      disabled={props.disabled}
      onCheckedChange={(checked: boolean | "indeterminate") =>
        props.onCommit(checked === true)
      }
    >
      <CheckboxIndicator class={checkboxIndicator}>
        <Icon icon={Check} size={11} strokeWidth={3} />
      </CheckboxIndicator>
    </Checkbox>
  );

  return (
    <Show when={props.kind !== "checkbox"} fallback={check()}>
      <span class="relative flex min-w-0 flex-1 items-center gap-1" data-invalid={error() ? "" : undefined}>
        <Input
          class={propertyInput}
          type={props.kind === "date" ? "date" : "text"}
          inputmode={
            props.kind === "number" ? "decimal" : props.kind === "url" ? "url" : undefined
          }
          aria-label={props.label}
          aria-invalid={error() ? "true" : undefined}
          title={error() || undefined}
          placeholder={
            props.placeholder ?? (props.kind === "url" ? "example.com" : "Empty")
          }
          autofocus={props.autofocus}
          disabled={props.disabled}
          value={text()}
          onValueChange={(value: string) => {
            setDraft(value);
            if (error()) setError("");
          }}
          onKeyDown={(event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget);
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancelBlur = true;
              cancel();
              if (event.currentTarget instanceof HTMLElement) event.currentTarget.blur();
              cancelBlur = false;
            }
          }}
          onBlur={(event: FocusEvent) => {
            if (cancelBlur || !commit(event.currentTarget)) return;
            if (props.value === undefined && draft() === null) props.onCancel?.();
          }}
        />
        <Show
          when={
            props.kind === "url" &&
            /^https?:\/\//i.test(String(props.value)) &&
            draft() === null
          }
        >
          <a
            class={cn(propertyIconButton, propertyHover)}
            href={String(props.value)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${props.label}`}
            title="Open link"
          >
            <Icon icon={ExternalLink} size={12} />
          </a>
        </Show>
        <Show when={error()}>
          <span class="flex-none text-[11px] whitespace-nowrap text-danger" role="alert">
            {error()}
          </span>
        </Show>
      </span>
    </Show>
  );
}
