/** @jsxImportSource @solidjs/web */
import { itonox } from "@itonox/core/bridge";
import { useApp } from "@itonox/core/context";
import { getEffectiveKeys, keyComboToLabel } from "@itonox/core/keybindings";
import { settingsSectionInfo } from "@itonox/core/settingsSections";
import {
  builtinExtensions,
  extensionSettingsSections,
  isExtensionEnabled,
  setExtensionEnabled,
} from "@itonox/core/extensions";
import { readableError } from "@itonox/ui/errors";
import { Dynamic } from "@solidjs/web";
import { TagSettings } from "@itonox/tags/ui/TagSettings";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { cn } from "@itonox/ui/cn";
import { relativeTime, fullTime } from "@itonox/ui/time";
import {
  alert,
  fieldInput,
  segmented,
  segmentedIndicator,
  segmentedItem,
  switchRoot,
  switchThumb,
} from "@itonox/ui/styles";
import { Input } from "@ui-sdk/solid/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import {
  ArrowLeft,
  EyeOff,
  Folder,
  GitBranch,
  MessageSquare,
  Moon,
  PanelLeft,
  ScrollText,
  Sun,
  X,
} from "lucide";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import type { Appearance, SidebarCollapsedStyle } from "@itonox/store/types";

/** The current ⌘, (or rebound) Settings shortcut as a label. */
function settingsKeyLabel(overrides: Parameters<typeof getEffectiveKeys>[1]) {
  const first = getEffectiveKeys("open-settings", overrides)[0];
  return first ? keyComboToLabel(first) : undefined;
}

function SectionHead(props: {
  icon: Parameters<typeof Icon>[0]["icon"];
  title: string;
  detail: string;
}) {
  return (
    <div class="flex items-center gap-3">
      <div class="grid size-[34px] flex-none place-items-center rounded-md bg-field-hover text-surface-muted">
        <Icon icon={props.icon} size={17} />
      </div>
      <div>
        <h2 class="text-[13.5px] font-semibold">{props.title}</h2>
        <p class="m-0 text-xs text-surface-muted">{props.detail}</p>
      </div>
    </div>
  );
}


/** Full-page Settings (appearance, Git, extensions, tags, …), shown in the content card. */
export function SettingsPage() {
  const app = useApp();
  // An extension's section reports long-running work here; Escape and Back wait for it.
  const [busy, setBusy] = createSignal(false);
  const [hiddenDraft, setHiddenDraft] = createSignal("");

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

  function addHiddenTag() {
    const tag = hiddenDraft().trim().replace(/^#/, "").toLowerCase();
    setHiddenDraft("");
    if (!tag || app.hiddenOverviewTags().includes(tag)) return;
    app.setHiddenOverviewTags([...app.hiddenOverviewTags(), tag]);
  }


  const [libraryFolder, setLibraryFolder] = createSignal("");
  const [movingLibrary, setMovingLibrary] = createSignal(false);
  const [libraryError, setLibraryError] = createSignal("");
  void itonox?.libraryFolder?.().then(setLibraryFolder, () => {});

  async function changeLibraryFolder() {
    if (movingLibrary()) return;
    setMovingLibrary(true);
    setLibraryError("");
    try {
      const folder = await app.changeLibraryFolder();
      if (folder) setLibraryFolder(folder);
    } catch (err) {
      setLibraryError(readableError(err));
    } finally {
      setMovingLibrary(false);
    }
  }

  // Falls back to the first section when the saved one is gone (its extension was turned off).
  const current = () => settingsSectionInfo(app.settingsSection());
  const showSection = (section: string) => current().id === section;
  let scroller: HTMLDivElement | undefined;
  createEffect(
    () => app.settingsSection(),
    () => scroller?.scrollTo({ top: 0 }),
  );

  void app.refreshGitStatus();
  const gitDetail = () => {
    const status = app.gitStatus();
    if (!status?.remote)
      return status?.autoCommit
        ? "Committing changes locally. Add a remote to back them up."
        : "Back up note files and conversations to a Git remote.";
    return `${status.remote} · ${status.branch}${
      status.autoCommit ? " · commits automatically" : ""
    }`;
  };
  const gitSummary = () => {
    const status = app.gitStatus();
    if (!status?.remote) return "";
    const parts = [
      status.lastSyncedAt
        ? `Last synced ${relativeTime(status.lastSyncedAt, Date.now())}`
        : "Not synced yet",
    ];
    if (status.pending)
      parts.push(`${status.pending} unsynced ${status.pending === 1 ? "note" : "notes"}`);
    return parts.join(" · ");
  };

  return (
    <div
      ref={scroller}
      class="relative z-3 h-full animate-fade-in overflow-y-auto bg-surface text-surface-fg scroll-on-move group-data-[library=settings]/shell:pr-[calc(var(--library-compact-w)-var(--sidebar-w,248px))] [&_a]:text-accent [&_a]:underline">
      <div class="mx-auto box-border flex w-full max-w-[680px] flex-col gap-3.5 px-7 pt-7 pb-12">
        <header class="flex items-center justify-between gap-3 pb-1.5">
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
              <p class="m-0 text-[11px] font-medium tracking-wide text-surface-muted uppercase">Settings</p>
              <h1 class="text-lg font-semibold tracking-[-0.01em]">{current().label}</h1>
              <p class="m-0 text-xs text-surface-muted">{current().description}</p>
            </div>
          </div>
          <Show when={settingsKeyLabel(app.keybindings())}>
            {(label) => <Kbd>{label()}</Kbd>}
          </Show>
        </header>

        <For each={extensionSettingsSections()}>
          {(entry) => (
            <Show when={showSection(entry.id)}>
              <Dynamic component={entry.component} setBusy={setBusy} />
            </Show>
          )}
        </For>

        <Show when={showSection("extensions")}>
          <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
            <div class="flex flex-col gap-3 px-[18px] py-3.5">
              <Show
                when={builtinExtensions().length}
                fallback={<p class="m-0 text-xs text-surface-muted">No extensions are built in.</p>}
              >
                <For each={builtinExtensions()}>
                  {(extension) => (
                    <label class="flex cursor-default items-center justify-between gap-4">
                      <span>
                        <span class="font-medium">{extension.name}</span>
                        <Show when={extension.description}>
                          <span class="m-0 block text-[11px] text-surface-muted">
                            {extension.description}
                          </span>
                        </Show>
                      </span>
                      <Switch
                        class={switchRoot}
                        checked={isExtensionEnabled(extension)}
                        disabled={busy()}
                        onCheckedChange={(on) => setExtensionEnabled(extension.id, on)}
                      >
                        <SwitchThumb class={switchThumb} />
                      </Switch>
                    </label>
                  )}
                </For>
              </Show>
            </div>
          </section>
        </Show>

        <Show when={showSection("git")}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
          <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
            <div class="min-w-0 flex-1">
              <SectionHead icon={GitBranch} title="Git sync" detail={gitDetail()} />
            </div>
            <div class="inline-flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy() || app.syncing()}
                onClick={() => void app.showGitSettings()}
              >
                {app.gitStatus()?.remote ? "Configure" : "Set up…"}
              </Button>
              <Show when={app.gitStatus()?.remote}>
                <Button
                  size="sm"
                  disabled={!!busy() || app.syncing()}
                  onClick={() => void app.syncNotes()}
                >
                  {app.syncing() ? "Syncing…" : "Sync now"}
                </Button>
              </Show>
            </div>
          </div>
          <Show when={gitSummary() || app.gitStatus()?.lastError}>
            <div class="flex flex-col gap-2 border-t border-separator px-[18px] py-3">
              <Show when={gitSummary()}>
                <p
                  class="m-0 text-xs text-surface-muted"
                  title={
                    app.gitStatus()?.lastSyncedAt
                      ? fullTime(app.gitStatus()!.lastSyncedAt!)
                      : undefined
                  }
                >
                  {gitSummary()}
                </p>
              </Show>
              <Show when={app.gitStatus()?.lastError}>
                <div class={alert("danger")} role="alert">
                  Last sync failed: {app.gitStatus()?.lastError}
                </div>
              </Show>
            </div>
          </Show>
        </section>
        </Show>

        <Show when={showSection("storage")}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <div class="min-w-0 flex-1">
            <SectionHead
              icon={Folder}
              title="Notes folder"
              detail="Where your note files are saved. Changing it moves them."
            />
            <Show when={libraryFolder()}>
              <p
                class="m-0 mt-2 truncate pl-[46px] font-mono text-[11.5px] text-surface-muted"
                title={libraryFolder()}
              >
                {libraryFolder()}
              </p>
            </Show>
            <Show when={libraryError()}>
              <p class="m-0 mt-1.5 pl-[46px] text-xs text-danger">{libraryError()}</p>
            </Show>
          </div>
          <div class="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy() || !libraryFolder()}
              onClick={() => void itonox.revealLibraryFolder()}
            >
              Show in Finder
            </Button>
            <Button
              size="sm"
              disabled={!!busy() || app.syncing() || movingLibrary()}
              onClick={() => void changeLibraryFolder()}
            >
              {movingLibrary() ? "Moving…" : "Change…"}
            </Button>
          </div>
        </section>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <SectionHead
            icon={ScrollText}
            title="Logs"
            detail="Errors and diagnostics from the whole app, for when something goes wrong."
          />
          <Button size="sm" variant="outline" onClick={() => void itonox.revealLogs()}>
            Show logs
          </Button>
        </section>
        </Show>

        <Show when={showSection("appearance")}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <SectionHead
            icon={app.appearance() === "dark" ? Moon : Sun}
            title="Appearance"
            detail="Choose between light and dark workspace themes."
          />
          <SegmentedControl
            class={segmented}
            aria-label="Appearance"
            value={app.appearance()}
            onValueChange={(value) => value && app.setAppearance(value as Appearance)}
          >
            <SegmentedControlIndicator class={segmentedIndicator} />
            <SegmentedControlItem class={segmentedItem} value="light">
              <Icon icon={Sun} size={12} />
              Light
            </SegmentedControlItem>
            <SegmentedControlItem class={segmentedItem} value="dark">
              <Icon icon={Moon} size={12} />
              Dark
            </SegmentedControlItem>
          </SegmentedControl>
        </section>
        </Show>

        <Show when={showSection("sidebar")}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <SectionHead
            icon={PanelLeft}
            title="When collapsed"
            detail="Keep an icon rail, or hide the sidebar completely."
          />
          <SegmentedControl
            class={segmented}
            aria-label="When collapsed"
            value={app.collapsedStyle()}
            onValueChange={(value) =>
              value && app.setCollapsedStyle(value as SidebarCollapsedStyle)
            }
          >
            <SegmentedControlIndicator class={segmentedIndicator} />
            <SegmentedControlItem class={segmentedItem} value="rail">
              Icon rail
            </SegmentedControlItem>
            <SegmentedControlItem class={segmentedItem} value="hidden">
              Hidden
            </SegmentedControlItem>
          </SegmentedControl>
        </section>

        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <SectionHead
            icon={PanelLeft}
            title="Compact mode"
            detail="Hide the sidebar until you move the pointer to the left edge."
          />
          <Switch
            class={switchRoot}
            aria-label="Compact mode"
            checked={app.sidebarMode() === "compact"}
            onCheckedChange={(on) => app.setSidebarMode(on ? "compact" : "expanded")}
          >
            <SwitchThumb class={switchThumb} />
          </Switch>
        </section>
        </Show>

        <Show when={showSection("claude")}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
          <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
            <SectionHead
              icon={MessageSquare}
              title="Claude"
              detail="Let Claude describe and tag your notes in the background."
            />
            <Button size="sm" variant="outline" onClick={() => app.showActivity()}>
              Show AI activity
            </Button>
          </div>
          <div class="border-t border-separator px-[18px] py-3 flex flex-col gap-3">
            <label class="flex cursor-default items-center justify-between gap-4">
              <span>
                <span class="font-medium">Automatic AI indexing</span>
                <span class="m-0 block text-[11px] text-surface-muted">
                  Summarize changed notes so search can find them by meaning.
                </span>
              </span>
              <Switch
                class={switchRoot}
                checked={app.autoIndex()}
                onCheckedChange={(on) => app.setAutoIndex(on)}
              >
                <SwitchThumb class={switchThumb} />
              </Switch>
            </label>
            <label class="flex cursor-default items-center justify-between gap-4">
              <span>
                <span class="font-medium">Automatic AI tagging</span>
                <span class="m-0 block text-[11px] text-surface-muted">
                  Add suggested tags to notes when they are indexed.
                </span>
              </span>
              <Switch
                class={switchRoot}
                checked={app.autoTag()}
                onCheckedChange={(on) => app.setAutoTag(on)}
              >
                <SwitchThumb class={switchThumb} />
              </Switch>
            </label>
          </div>
        </section>
        </Show>

        <Show when={showSection("tags")}>
        <TagSettings />

        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border flex flex-col gap-3 px-[18px] py-3.5">
          <SectionHead
            icon={EyeOff}
            title="Hidden tags"
            detail="Tags not shown on note cards in the All notes view."
          />
          <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Hidden tags">
            <Show
              when={app.hiddenOverviewTags().length > 0}
              fallback={<span class="m-0 text-xs text-surface-muted">All tags are shown.</span>}
            >
              <For each={app.hiddenOverviewTags()}>
                {(tag) => (
                  <span class="inline-flex items-center gap-1 rounded-full bg-field-hover py-0.5 pr-1 pl-[9px] text-xs">
                    {tag}
                    <button
                      type="button"
                      class="grid size-4 place-items-center rounded-full bg-transparent p-0 text-surface-muted hover:bg-field-hover hover:text-surface-fg"
                      aria-label={`Show tag ${tag} in All notes`}
                      onClick={() =>
                        app.setHiddenOverviewTags(
                          app.hiddenOverviewTags().filter((item) => item !== tag),
                        )
                      }
                    >
                      <Icon icon={X} size={11} />
                    </button>
                  </span>
                )}
              </For>
            </Show>
          </div>
          <form
            class="inline-flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              addHiddenTag();
            }}
          >
            <Input
              class={cn(fieldInput, "h-[30px] max-w-[240px]")}
              value={hiddenDraft()}
              onValueChange={setHiddenDraft}
              placeholder="Tag to hide"
              aria-label="Tag to hide"
            />
            <Button type="submit" size="sm" variant="outline" disabled={!hiddenDraft().trim()}>
              Hide
            </Button>
          </form>
        </section>
        </Show>
      </div>
    </div>
  );
}
