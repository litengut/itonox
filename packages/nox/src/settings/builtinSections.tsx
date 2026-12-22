/** @jsxImportSource @solidjs/web */
import { nox } from "@nox/core/bridge";
import { defineExtension, points, type SettingsSectionSpec, useServices } from "@nox/core/extensions";
import { readableError } from "@nox/ui/errors";
import { PropertySettings } from "@nox/properties/PropertySettings";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { Kbd } from "@nox/ui/Kbd";
import { cn } from "@nox/ui/cn";
import { Segmented, Switch, ToggleRow } from "@nox/ui/Controls";
import { card, fieldInput } from "@nox/ui/styles";
import { Input } from "@ui-sdk/solid/input";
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
import type { SidebarCollapsedStyle } from "@nox/sidebar/sidebarState";
import type { Appearance } from "@nox/core/register";

const cardRow = cn(card, "flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5");

function SectionHead(props: {
  icon: Parameters<typeof Icon>[0]["icon"];
  title: string;
  detail: string;
}) {
  return (
    <div class="flex items-center gap-3">
      <div class="grid size-[34px] flex-none place-items-center rounded-md bg-surface text-surface-muted shadow-[0_1px_2px_oklch(0_0_0/8%)] inset-ring inset-ring-border">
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
  const services = useServices();
  return (
    <>
        <section class={cardRow}>
          <SectionHead
            icon={services.ui.appearance() === "dark" ? Moon : Sun}
            title="Appearance"
            detail="Choose between light and dark workspace themes."
          />
          <Segmented
            label="Appearance"
            value={services.ui.appearance()}
            onChange={(value) => services.ui.setAppearance(value as Appearance)}
            options={[
              { value: "light", label: "Light", icon: Sun },
              { value: "dark", label: "Dark", icon: Moon },
            ]}
          />
        </section>
            </>
  );
}

export function SidebarSection() {
  const services = useServices();
  return (
    <>
        <section class={cardRow}>
          <SectionHead
            icon={PanelLeft}
            title="When collapsed"
            detail="Keep an icon rail, or hide the sidebar completely."
          />
          <Segmented
            label="When collapsed"
            value={services.sidebar.collapsedStyle()}
            onChange={(value) => services.sidebar.setCollapsedStyle(value as SidebarCollapsedStyle)}
            options={[
              { value: "rail", label: "Icon rail" },
              { value: "hidden", label: "Hidden" },
            ]}
          />
        </section>

        <section class={cardRow}>
          <SectionHead
            icon={PanelLeft}
            title="Compact mode"
            detail="Hide the sidebar until you move the pointer to the left edge."
          />
          <Switch
            label="Compact mode"
            checked={services.sidebar.mode() === "compact"}
            onChange={(on) => services.sidebar.setMode(on ? "compact" : "expanded")}
          />
        </section>
            </>
  );
}

export function ClaudeSection() {
  const services = useServices();
  return (
    <>
        <section class={card}>
          <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
            <SectionHead
              icon={MessageSquare}
              title="Claude"
              detail="Let Claude describe and tag your notes in the background."
            />
            <Button size="sm" variant="outline" onClick={() => services.aiIndex.showActivity()}>
              Show AI activity
            </Button>
          </div>
          <div class="border-t border-separator px-[18px] py-3 flex flex-col gap-3">
            <ToggleRow
              title="Automatic AI indexing"
              detail="Summarize changed notes so search can find them by meaning."
              checked={services.aiIndex.autoIndex()}
              onChange={(on) => services.aiIndex.setAutoIndex(on)}
            />
            <ToggleRow
              title="Automatic AI tagging"
              detail="Add suggested tags to notes when they are indexed."
              checked={services.aiIndex.autoTag()}
              onChange={(on) => services.aiIndex.setAutoTag(on)}
            />
          </div>
        </section>
            </>
  );
}

export function PropertiesSection() {
  const services = useServices();
  const [hiddenDraft, setHiddenDraft] = createSignal("");
  function addHiddenTag() {
    const tag = hiddenDraft().trim().replace(/^#/, "").toLowerCase();
    setHiddenDraft("");
    if (!tag || services.tags.hiddenOverviewTags().includes(tag)) return;
    services.tags.setHiddenOverviewTags([...services.tags.hiddenOverviewTags(), tag]);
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
              when={services.tags.hiddenOverviewTags().length > 0}
              fallback={<span class="m-0 text-xs text-surface-muted">All tags are shown.</span>}
            >
              <For each={services.tags.hiddenOverviewTags()}>
                {(tag) => (
                  <span class="inline-flex items-center gap-1 rounded-full bg-field-hover py-0.5 pr-1 pl-[9px] text-xs">
                    {tag}
                    <button
                      type="button"
                      class="grid size-4 place-items-center rounded-full bg-transparent p-0 text-surface-muted hover:bg-field-hover hover:text-surface-fg"
                      aria-label={`Show tag ${tag} in All notes`}
                      onClick={() =>
                        services.tags.setHiddenOverviewTags(
                          services.tags.hiddenOverviewTags().filter((item) => item !== tag),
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
  const services = useServices();
  const [libraryFolder, setLibraryFolder] = createSignal("");
  const [movingLibrary, setMovingLibrary] = createSignal(false);
  const [libraryError, setLibraryError] = createSignal("");
  void nox?.libraryFolder?.().then(setLibraryFolder, () => {});

  async function changeLibraryFolder() {
    if (movingLibrary()) return;
    setMovingLibrary(true);
    setLibraryError("");
    try {
      const folder = await services.library.changeFolder();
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
              onClick={() => void nox.revealLibraryFolder()}
            >
              Show in Finder
            </Button>
            <Button
              size="sm"
              disabled={services.library.busy() || movingLibrary()}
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
          <Button size="sm" variant="outline" onClick={() => void nox.revealLogs()}>
            Show logs
          </Button>
        </section>
            </>
  );
}

export function ExtensionsSection() {
  const services = useServices();
  // Locked extensions are always on and not listed.
  const extensions = () => services.extensions.list().filter((extension) => !extension.locked);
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
                      checked={services.extensions.enabled(extension.id)}
                                            onChange={(on) => services.extensions.setEnabled(extension.id, on)}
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
