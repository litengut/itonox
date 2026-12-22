/** @jsxImportSource @solidjs/web */
import { Loader, X } from "lucide";
import { createEffect, createSignal, Match, Show, Switch } from "solid-js";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { useServices } from "@nox/core/extensions";

/** Floating status pill (message, saving, indexing) at the card's bottom left. */
const statusPill =
  "status-pill absolute bottom-3 left-3 z-5 box-border inline-flex h-[30px] max-w-[min(420px,calc(100%-24px))] animate-pill-in items-center gap-2 rounded-full bg-popover pr-1.5 pl-3 text-[12px] font-medium text-popover-fg shadow-popover backdrop-blur-[20px] backdrop-saturate-150 data-[expanded=true]:h-auto data-[expanded=true]:max-w-[min(640px,calc(100%-24px))] data-[expanded=true]:items-start data-[expanded=true]:rounded-md data-[expanded=true]:py-2 data-[tone=error]:text-danger";

export function StatusPill() {
  const { aiIndex, notes, ui } = useServices();
  const text = () => {
    const status = notes.saveStatus();
    return status === "Saving…" || status === "Save failed" ? status : "";
  };

  const [expanded, setExpanded] = createSignal(false);
  createEffect(
    () => ui.messageText(),
    () => { setExpanded(false); },
  );

  // Keep the full message available for reading and copying.
  createEffect(
    () => expanded() ? "" : ui.messageText(),
    (message) => {
      if (!message) return;
      const timer = window.setTimeout(() => {
        if (ui.messageText() === message) ui.message("");
      }, 12_000);
      return () => window.clearTimeout(timer);
    },
  );

  return (
    <Switch>
      <Match when={ui.messageText()}>
        <div
          class={statusPill}
          role="status"
          aria-live="polite"
          data-expanded={expanded()}
        >
          <Show
            when={expanded()}
            fallback={
              <button
                type="button"
                class="cursor-pointer truncate"
                title="Show full message"
                onClick={() => setExpanded(true)}
              >
                {ui.messageText()}
              </button>
            }
          >
            <div
              class="max-h-[50vh] overflow-auto leading-[1.5] wrap-anywhere whitespace-pre-wrap select-text"
              tabindex="0"
            >{ui.messageText()}</div>
          </Show>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss message"
            title="Dismiss"
            onClick={() => ui.message("")}
          >
            <Icon icon={X} size={12} />
          </Button>
        </div>
      </Match>
      <Match when={text()}>
        <div
          class={statusPill}
          role="status"
          aria-live="polite"
          data-tone={text() === "Save failed" ? "error" : undefined}
        >
          <Show when={text() === "Saving…"}>
            <Icon icon={Loader} size={13} class="spin" />
          </Show>
          <span class="truncate">{text()}</span>
        </div>
      </Match>
      <Match when={aiIndex.indexProgress()}>
        <button
          type="button"
          class={`${statusPill} cursor-default pr-3 hover:brightness-97`}
          role="status"
          aria-live="polite"
          title="Show AI activity"
          onClick={() => aiIndex.showActivity()}
        >
          <Icon icon={Loader} size={13} class="spin" />
          <span class="truncate">{aiIndex.indexProgress()}</span>
        </button>
      </Match>
    </Switch>
  );
}
