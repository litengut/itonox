/** @jsxImportSource @solidjs/web */
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Check } from "lucide";
import { createEffect, createSignal, For, Show } from "solid-js";
import type { PdfState } from "../state";
import type { PdfImportRequest } from "../types";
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
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import {
  alert,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
} from "@itonox/ui/styles";

/**
 * Page picker for PDF imports: shows a thumbnail of every page so the pages
 * to place on the canvas can be chosen by clicking them (shift-click selects
 * a range), plus the column count and an optional crop.
 */
export function PdfImportDialog(props: { state: PdfState }) {
  return (
    <Dialog
      open={!!props.state.importRequest()}
      onOpenChange={(open) => {
        if (open) return;
        props.state.importRequest()?.cancel();
        props.state.closeImport();
      }}
    >
      <Show when={props.state.importRequest()} keyed>
        {(request) => <PdfImportContent request={request} close={props.state.closeImport} />}
      </Show>
    </Dialog>
  );
}

function PdfImportContent(props: { request: PdfImportRequest; close: () => void }) {
  const request = props.request;
  const numbers = Array.from({ length: request.count }, (_, index) => index + 1);
  const [selected, setSelected] = createSignal(new Set(numbers));
  const [thumbs, setThumbs] = createSignal<Record<number, string>>({});
  const [columns, setColumns] = createSignal(1);
  const [crop, setCrop] = createSignal("");
  const [error, setError] = createSignal("");
  let anchor = 1;

  // Render the previews one page at a time, in order, until the dialog closes.
  createEffect(
    () => request,
    (current) => {
      let cancelled = false;
      void (async () => {
        for (const page of numbers) {
          if (cancelled) return;
          try {
            const image = await current.thumbnail(page);
            if (cancelled) return;
            setThumbs((old) => ({ ...old, [page]: image }));
          } catch {
            // The document closes when the dialog does; stop quietly.
            return;
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    },
  );

  function toggle(page: number, range: boolean) {
    setSelected((old) => {
      const next = new Set(old);
      if (range) {
        const on = !old.has(page) || old.has(anchor);
        const [from, to] = anchor < page ? [anchor, page] : [page, anchor];
        for (let item = from; item <= to; item++)
          on ? next.add(item) : next.delete(item);
      } else if (next.has(page)) next.delete(page);
      else next.add(page);
      return next;
    });
    anchor = page;
  }

  const count = () => selected().size;

  return (
    <DialogContent class="w-[min(760px,calc(100vw-32px))]">
      <DialogHeader>
        <DialogTitle>Import PDF</DialogTitle>
        <DialogDescription>
          {request.name} · {request.count}{" "}
          {request.count === 1 ? "page" : "pages"}. Click pages to choose which
          to import; shift-click selects a range.
        </DialogDescription>
      </DialogHeader>
      <form
        class={dialogForm}
        onSubmit={(event) => {
          event.preventDefault();
          try {
            request.confirm(
              numbers.filter((page) => selected().has(page)),
              columns(),
              crop(),
            );
            props.close();
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
          }
        }}
      >
        <div class="flex items-center gap-2 text-xs text-surface-muted">
          <span class="flex-1">
            {count()} of {request.count} selected
          </span>
          <Button
            type="button"
            size="xs"
            onClick={() => setSelected(new Set(numbers))}
          >
            Select all
          </Button>
          <Button
            type="button"
            size="xs"
            onClick={() => setSelected(new Set<number>())}
          >
            Select none
          </Button>
        </div>
        <div class="grid max-h-[min(52vh,520px)] grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2.5 overflow-auto rounded-sm bg-field p-2.5">
          <For each={numbers}>
            {(page) => {
              const on = () => selected().has(page);
              return (
                <button
                  type="button"
                  class="group relative flex cursor-default flex-col items-center gap-1 rounded-sm p-1.5 text-[11px] text-surface-muted outline-none transition-[background-color,box-shadow] duration-120 hover:bg-field-hover focus-visible:ring-3 focus-visible:ring-accent-soft data-on:text-surface-fg"
                  data-on={on() ? "" : undefined}
                  aria-pressed={on() ? "true" : "false"}
                  aria-label={`Page ${page}`}
                  onClick={(event) => toggle(page, event.shiftKey)}
                >
                  <div
                    class={cn(
                      "relative grid aspect-[3/4] w-full place-items-center overflow-hidden rounded-[3px] bg-white inset-ring inset-ring-black/10 transition-[opacity,box-shadow] duration-120",
                      on() ? "ring-2 ring-accent" : "opacity-45",
                    )}
                  >
                    <Show
                      when={thumbs()[page]}
                      fallback={
                        <span class="text-[11px] text-neutral-400">…</span>
                      }
                    >
                      {(src) => (
                        <img
                          src={src()}
                          alt=""
                          draggable={false}
                          class="size-full object-contain"
                        />
                      )}
                    </Show>
                    <span class="absolute top-1 right-1 grid size-4 place-items-center rounded-full bg-black/25 text-white group-data-on:bg-accent">
                      <Show when={on()}>
                        <Icon icon={Check} size={10} strokeWidth={3.5} />
                      </Show>
                    </span>
                  </div>
                  {page}
                </button>
              );
            }}
          </For>
        </div>
        <div class="grid grid-cols-[110px_1fr] gap-3">
          <Field class={fieldClass}>
            <FieldLabel class={fieldLabel}>Columns</FieldLabel>
            <Input
              class={fieldInput}
              type="number"
              min={1}
              max={10}
              required
              value={String(columns())}
              onValueChange={(value) => setColumns(Number(value))}
            />
          </Field>
          <Field class={fieldClass}>
            <FieldLabel class={fieldLabel}>
              Crop to PDF coordinates (optional)
            </FieldLabel>
            <Input
              class={fieldInput}
              placeholder="left, bottom, right, top"
              value={crop()}
              onValueChange={setCrop}
            />
          </Field>
        </div>
        <Show when={error()}>
          <div class={alert("danger")} role="alert">
            {error()}
          </div>
        </Show>
        <DialogFooter>
          <DialogClose class={buttonClass("secondary")}>Cancel</DialogClose>
          <Button type="submit" variant="primary" disabled={!count()}>
            Import {count()} {count() === 1 ? "page" : "pages"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
