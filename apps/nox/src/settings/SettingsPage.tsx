/** @jsxImportSource @solidjs/web */
import { useApp } from "@itonox/core/context";
import { settingsSectionInfo, settingsSections } from "@itonox/core/settingsSections";
import { Dynamic } from "@solidjs/web";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { sectionLabel } from "@itonox/ui/styles";
import { ArrowLeft } from "lucide";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { points } from "@itonox/core/extensions";

/** Full-page Settings (appearance, Git, extensions, tags, …), shown in the content card. */
export function SettingsPage() {
  const app = useApp();
  // An extension's section reports long-running work here; Escape and Back wait for it.
  const [busy, setBusy] = createSignal(false, { ownedWrite: true });

  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy() && !event.defaultPrevented) {
        if (document.querySelector('[data-slot="dialog-content"], [data-slot="popover-content"]'))
          return;
        event.preventDefault();
        app.closeSettings();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Falls back to the first section when the saved one is gone (its extension was turned off).
  const current = () => settingsSectionInfo(app.settingsSection());
  const sections = () => [...points.settingsSections.items()].sort((a, b) => a.order - b.order);
  let scroller: HTMLDivElement | undefined;
  createEffect(
    () => app.settingsSection(),
    () => scroller?.scrollTo({ top: 0 }),
  );

  return (
    <div
      ref={scroller}
      class="relative z-3 h-full animate-fade-in overflow-y-auto bg-surface text-surface-fg scroll-on-move group-data-[library=settings]/shell:pr-[calc(var(--library-compact-w)-var(--sidebar-w,248px))] [&_a]:text-accent [&_a]:underline">
      <div class="mx-auto box-border flex w-full max-w-[680px] flex-col gap-3.5 px-7 pb-12">
        <header class="sticky top-0 z-2 -mx-7 flex items-center justify-between gap-3 bg-[color-mix(in_oklch,var(--surface)_82%,transparent)] px-7 pt-7 pb-3 backdrop-blur-[16px] backdrop-saturate-150">
          <div class="inline-flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Back"
              disabled={!!busy()}
              onClick={() => app.closeSettings()}
            >
              <Icon icon={ArrowLeft} size={16} />
            </Button>
            <div>
              <p class={sectionLabel}>Settings</p>
              <h1 class="text-lg font-semibold tracking-[-0.01em]">{current().label}</h1>
              <p class="m-0 text-xs text-surface-muted">{current().description}</p>
            </div>
          </div>
          <Show when={app.commands.keyLabel("workbench.settings")}>
            {(label) => <Kbd>{label()}</Kbd>}
          </Show>
        </header>

        <For each={sections()}>
          {(entry) => (
            <Show when={current().id === entry.id}>
              <Dynamic
                component={entry.component}
                setBusy={(next: boolean) => {
                  setBusy(next);
                }}
              />
            </Show>
          )}
        </For>
      </div>
    </div>
  );
}
