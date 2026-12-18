/** @jsxImportSource @solidjs/web */
import { Shuffle } from "lucide";
import { createEffect, createSignal, For } from "solid-js";
import { useApp } from "@itonox/core/context";
import {
  randomSpaceTheme,
  spaceIcons,
  spaceThemeNames,
  spaceThemes,
  type SpaceCustomTheme,
  type SpaceIcon,
  type SpaceTheme,
} from "../themes";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { Panel } from "@itonox/ui/Panel";
import { spaceIconNodes } from "../model";
import { themeTint, transitionSpaceTint } from "../tint";

/**
 * Rightmost bookend page in the sidebar's scroll-snap strip (like Zen's
 * "Create a Space" screen): lets the user name a space, pick its icon and
 * theme, and create it directly from the sidebar.
 */
export function CreateSpacePage(props: {
  current: boolean;
  pendingTheme: SpaceCustomTheme;
  onPendingThemeChange: (theme: SpaceCustomTheme) => void;
  onCancel: () => void;
}) {
  const app = useApp();
  const [name, setName] = createSignal("");
  const [icon, setIcon] = createSignal<SpaceIcon>("Sparkles");
  const [theme, setTheme] = createSignal<SpaceTheme>("night");
  const [usingPreset, setUsingPreset] = createSignal(false);
  let nameInput!: HTMLInputElement;

  function rollRandomTheme() {
    const generated = randomSpaceTheme();
    setUsingPreset(false);
    props.onPendingThemeChange(generated);
    transitionSpaceTint(generated, 180);
  }

  function pickDefaults() {
    const spaces = app.spaces();
    const usedThemes = new Set(spaces.map((space) => space.look.theme));
    const usedIcons = new Set(spaces.map((space) => space.icon));
    setName("");
    setUsingPreset(false);
    setTheme(
      spaceThemeNames.find((t) => !usedThemes.has(t)) ??
        spaceThemeNames[spaces.length % spaceThemeNames.length]!,
    );
    setIcon(
      spaceIcons.find((i) => !usedIcons.has(i)) ??
        spaceIcons[spaces.length % spaceIcons.length]!,
    );
  }

  createEffect(
    () => props.current,
    (current) => {
      if (!current) return;
      pickDefaults();
      requestAnimationFrame(() => nameInput?.focus());
    },
  );

  function submit(event?: Event) {
    event?.preventDefault();
    app.addSpace({
      name: name().trim() || undefined,
      icon: icon(),
      theme: theme(),
      customTheme: usingPreset() ? undefined : props.pendingTheme,
    });
    setName("");
  }

  return (
    <section
      class="page create-space-page"
      aria-label="Create a Space"
      aria-hidden={props.current ? undefined : "true"}
      inert={!props.current}
      data-current={props.current ? "" : undefined}
    >
      <Panel class="page-card">
        <form class="create-space-form" onSubmit={submit}>
          <header class="create-space-head">
            <h2>Create a Space</h2>
            <p>Spaces are used to organize your notes, tabs, and folders.</p>
          </header>

          <div class="create-space-field">
            <div class="create-space-name-row">
              <span class="create-space-preview-icon" aria-hidden="true">
                <Icon icon={spaceIconNodes[icon()]} size={15} />
              </span>
              <input
                ref={nameInput}
                type="text"
                class="create-space-input"
                placeholder={`Space ${app.spaces().length + 1}`}
                aria-label="Space Name"
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    props.onCancel();
                  }
                }}
              />
            </div>
          </div>

          <div class="create-space-section">
            <div class="flex items-center justify-between">
              <span class="create-space-label">Theme</span>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] transition hover:bg-[var(--hover)] hover:text-[var(--fg)]"
                title="Generate random theme"
                onClick={rollRandomTheme}
              >
                <Icon icon={Shuffle} size={12} />
                Random
              </button>
            </div>
            <div class="create-space-themes" role="radiogroup" aria-label="Space theme">
              <For each={spaceThemeNames}>
                {(themeName) => {
                  const { label, h, c } = spaceThemes[themeName];
                  const selected = () => usingPreset() && theme() === themeName;
                  return (
                    <button
                      type="button"
                      role="radio"
                      class="create-space-swatch"
                      aria-checked={selected() ? "true" : "false"}
                      aria-label={label}
                      title={label}
                      data-selected={selected() ? "" : undefined}
                      style={`--swatch-h:${h};--swatch-c:${c}`}
                      onClick={() => {
                        setTheme(themeName);
                        setUsingPreset(true);
                        const tint = themeTint(themeName);
                        props.onPendingThemeChange(tint);
                        transitionSpaceTint(tint, 180);
                      }}
                    />
                  );
                }}
              </For>
            </div>
          </div>

          <div class="create-space-section">
            <span class="create-space-label">Icon</span>
            <div class="create-space-icons" role="radiogroup" aria-label="Space icon">
              <For each={spaceIcons}>
                {(iconName) => {
                  const selected = () => icon() === iconName;
                  return (
                    <button
                      type="button"
                      role="radio"
                      class="create-space-icon-btn"
                      aria-checked={selected() ? "true" : "false"}
                      aria-label={iconName}
                      title={iconName}
                      data-selected={selected() ? "" : undefined}
                      onClick={() => setIcon(iconName)}
                    >
                      <Icon icon={spaceIconNodes[iconName]} size={14} />
                    </button>
                  );
                }}
              </For>
            </div>
          </div>

          <div class="create-space-actions">
            <Button type="submit" variant="primary" size="md" class="create-space-btn">
              Create Space
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="md"
              class="create-space-btn"
              onClick={() => props.onCancel()}
            >
              Cancel
            </Button>
          </div>
        </form>
      </Panel>
    </section>
  );
}
