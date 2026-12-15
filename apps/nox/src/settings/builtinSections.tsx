/** @jsxImportSource @solidjs/web */
import { itonox } from "@itonox/core/bridge";
import { useApp } from "@itonox/core/context";
import { defineExtension, points, type SettingsSectionSpec } from "@itonox/core/extensions";
import { readableError } from "@itonox/ui/errors";
import { PropertySettings } from "@itonox/properties/PropertySettings";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";
import { cn } from "@itonox/ui/cn";
import {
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
  Blocks,
  EyeOff,
  Folder,
  MessageSquare,
  Moon,
  PanelLeft,
  SlidersHorizontal,
  ScrollText,
  Sun,
  X,
} from "lucide";
import { createSignal, For, Show } from "solid-js";
import type { Appearance, SidebarCollapsedStyle } from "@itonox/store/types";

const card = "overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border";
const cardRow = cn(card, "flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5");

function ToggleRow(props: {
  title: string;
  detail?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class="flex cursor-default items-center justify-between gap-4">
      <span>
        <span class="font-medium">{props.title}</span>
        <Show when={props.detail}>
          <span class="m-0 block text-[11px] text-surface-muted">{props.detail}</span>
        </Show>
      </span>
      <Switch
        class={switchRoot}
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={props.onChange}
      >
        <SwitchThumb class={switchThumb} />
      </Switch>
    </label>
  );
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



export function AppearanceSection() {
  const app = useApp();
  return (
    <>
        <section class={cardRow}>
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
            </>
  );
}

export function SidebarSection() {
  const app = useApp();
  return (
    <>
        <section class={cardRow}>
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

        <section class={cardRow}>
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
            </>
  );
}

export function ClaudeSection() {
  const app = useApp();
  return (
    <>
        <section class={card}>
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
            <ToggleRow
              title="Automatic AI indexing"
              detail="Summarize changed notes so search can find them by meaning."
              checked={app.autoIndex()}
              onChange={(on) => app.setAutoIndex(on)}
            />
            <ToggleRow
              title="Automatic AI tagging"
              detail="Add suggested tags to notes when they are indexed."
              checked={app.autoTag()}
              onChange={(on) => app.setAutoTag(on)}
            />
          </div>
        </section>
            </>
  );
}

export function PropertiesSection() {
  const app = useApp();
  const [hiddenDraft, setHiddenDraft] = createSignal("");
  function addHiddenTag() {
    const tag = hiddenDraft().trim().replace(/^#/, "").toLowerCase();
    setHiddenDraft("");
    if (!tag || app.hiddenOverviewTags().includes(tag)) return;
    app.setHiddenOverviewTags([...app.hiddenOverviewTags(), tag]);
  }
  return (
    <>
        <PropertySettings />

        <section class={cn(card, "flex flex-col gap-3 px-[18px] py-3.5")}>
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
            </>
  );
}

export function StorageSection() {
  const app = useApp();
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
  return (
    <>
        <section class={cardRow}>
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
              disabled={!libraryFolder()}
              onClick={() => void itonox.revealLibraryFolder()}
            >
              Show in Finder
            </Button>
            <Button
              size="sm"
              disabled={app.syncing() || movingLibrary()}
              onClick={() => void changeLibraryFolder()}
            >
              {movingLibrary() ? "Moving…" : "Change…"}
            </Button>
          </div>
        </section>
        <section class={cardRow}>
          <SectionHead
            icon={ScrollText}
            title="Logs"
            detail="Errors and diagnostics from the whole app, for when something goes wrong."
          />
          <Button size="sm" variant="outline" onClick={() => void itonox.revealLogs()}>
            Show logs
          </Button>
        </section>
            </>
  );
}

export function ExtensionsSection() {
  const app = useApp();
  // Locked extensions are always on and not listed.
  const extensions = () => app.extensionHost.list().filter((extension) => !extension.locked);
  return (
    <>
          <section class={card}>
            <div class="flex flex-col gap-3 px-[18px] py-3.5">
              <Show
                when={extensions().length}
                fallback={<p class="m-0 text-xs text-surface-muted">No extensions are built in.</p>}
              >
                <For each={extensions()}>
                  {(extension) => (
                    <ToggleRow
                      title={extension.name}
                      detail={extension.description}
                      checked={app.extensionHost.enabled(extension.id)}
                                            onChange={(on) => app.extensionHost.setEnabled(extension.id, on)}
                    />
                  )}
                </For>
              </Show>
            </div>
          </section>
            </>
  );
}

const sections = [
  { id: "appearance", label: "Appearance", hint: "Light or dark", description: "Choose how the workspace looks.", icon: Sun, order: 100, component: AppearanceSection },
  { id: "sidebar", label: "Sidebar", hint: "Rail & compact mode", description: "Decide how the sidebar behaves when it is collapsed.", icon: PanelLeft, order: 200, component: SidebarSection },
  {
    // Kept as "tags" so saved sessions and the command palette still land here.
    id: "tags",
    label: "Properties",
    hint: "Tags, fields & options",
    description: "Manage tags, property types, options, colors and visibility on note cards.",
    icon: SlidersHorizontal,
    order: 300,
    component: PropertiesSection,
  },
  { id: "claude", label: "Claude & AI", hint: "Indexing & tagging", description: "Let Claude describe and tag your notes in the background.", icon: MessageSquare, order: 400, component: ClaudeSection },
  { id: "storage", label: "Notes folder", hint: "Where notes are saved", description: "Where your notes live on disk, and the app's logs.", icon: Folder, order: 900, component: StorageSection },
  { id: "extensions", label: "Extensions", hint: "Built-in features", description: "Turn built-in extensions on or off.", icon: Blocks, order: 1000, component: ExtensionsSection },
] satisfies SettingsSectionSpec[];

/** The app's own settings sections, contributed through a locked extension. */
export const appSettingsExtension = defineExtension({
  id: "app",
  name: "App settings",
  locked: true,
  activate(ext) {
    for (const section of sections) ext.contribute(points.settingsSections, section);
  },
});
