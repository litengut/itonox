/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
import { useApp } from "@itonox/core/context";
import { pickSyncProvider, syncProviders } from "@itonox/core/extensions";
import { getEffectiveKeys, keyComboToLabel } from "@itonox/core/keybindings";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@itonox/ui/Popover";
import { spin } from "@itonox/ui/styles";
import { Settings } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";

/** The current ⌘, (or rebound) Settings shortcut as a label. */
function settingsKeyLabel(overrides: Parameters<typeof getEffectiveKeys>[1]) {
  const first = getEffectiveKeys("open-settings", overrides)[0];
  return first ? keyComboToLabel(first) : undefined;
}

/** Sync status row at the bottom of the sidebar, with the providers' popover. */
export function SyncFooter() {
  const app = useApp();
  const [open, setOpen] = createSignal(false);
  const close = () => setOpen(false);

  const active = createMemo(() => pickSyncProvider(syncProviders(), app.activeNote()));
  // The reported provider first, then the others.
  const ordered = createMemo(() => {
    const first = active();
    return first ? [first, ...syncProviders().filter((p) => p !== first)] : [];
  });

  return (
    <div class="flex flex-none items-center gap-1 px-2 py-1.5 text-fg" aria-label="Sync status">
      <Show when={active()} fallback={<div class="min-w-0 flex-1" />}>
        {(provider) => (
          <Popover open={open()} onOpenChange={(next) => setOpen(next)}>
            <PopoverTrigger
              class="flex h-7 min-w-0 flex-1 basis-0 cursor-default items-center gap-2 rounded-sm bg-transparent px-2 text-left text-xs text-fg-muted hover:bg-hover hover:text-fg data-open:bg-hover data-open:text-fg"
              title={provider().status().title}
            >
              <Show
                when={provider().status().dot}
                fallback={
                  <Icon
                    icon={provider().status().icon}
                    size={12}
                    class={provider().status().busy ? spin : "opacity-75"}
                  />
                }
              >
                {(dot) => (
                  <span
                    class={cn(
                      "size-2 flex-none rounded-full",
                      dot() === "danger" ? "bg-danger" : "bg-warning",
                    )}
                    aria-hidden="true"
                  />
                )}
              </Show>
              <span class="min-w-0 truncate">{provider().status().label}</span>
            </PopoverTrigger>
            <PopoverContent
              class="flex w-[300px] flex-col overflow-hidden p-0"
              side="top"
              align="start"
              sideOffset={8}
            >
              <div class="flex items-center justify-between pt-2 pr-2.5 pb-1 pl-3 text-xs font-semibold">
                <span>Sync</span>
              </div>
              <div class="flex flex-col gap-1.5 border-b border-separator px-2 pt-1.5 pb-2">
                <For each={ordered()}>
                  {(item) => (
                    <Show when={item.Actions}>
                      {(actions) => (
                        <Dynamic
                          component={actions()}
                          active={item === provider()}
                          close={close}
                        />
                      )}
                    </Show>
                  )}
                </For>
              </div>
              <Show when={provider().Details}>
                {(details) => <Dynamic component={details()} close={close} />}
              </Show>
            </PopoverContent>
          </Popover>
        )}
      </Show>
      <Button
        variant="ghost"
        size="icon-xs"
        class="text-fg-muted"
        aria-label="Settings"
        aria-pressed={app.settingsOpen() ? "true" : "false"}
        title={`Settings${settingsKeyLabel(app.keybindings()) ? ` (${settingsKeyLabel(app.keybindings())})` : ""}`}
        onClick={() => {
          close();
          if (app.settingsOpen()) app.closeSettings();
          else app.openSettings();
        }}
      >
        <Icon icon={Settings} size={14} />
      </Button>
    </div>
  );
}
