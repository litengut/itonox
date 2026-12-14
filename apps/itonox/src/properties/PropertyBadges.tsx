/** @jsxImportSource @solidjs/web */
import { createMemo, For, Show } from "solid-js";
import { useApp } from "../app/context";
import type { Note } from "../notes";
import { defaultTagColor, tagColorClass, tagForeground, tagIcons } from "../sidebarModel";
import { normalizeTag } from "../tagQuery";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";
import { cn } from "../ui/cn";
import { Icon } from "../ui/Icon";
import { cardBadges, type PropertyBadge } from "./edit";
import { propertyText, readProperty } from "./model";
import { propertyIcon } from "./NoteProperties";
import "./properties.css";

function Badge(props: {
  badge: PropertyBadge;
  active: boolean;
  onFilter: (term: string) => void;
}) {
  const display = () => props.badge.def.display ?? (props.badge.option ? "full" : "pair");
  const color = () =>
    props.badge.option &&
    (props.badge.option.color ?? defaultTagColor(props.badge.option.name));
  const label = () =>
    props.badge.empty
      ? `${props.badge.def.name} is empty`
      : `Filter by ${props.badge.def.name} ${props.badge.text}`;
  return (
    <button
      type="button"
      class={cn(
        "note-badge property-badge",
        color() && tagColorClass(color()!),
        color() && tagForeground(color()!),
      )}
      data-empty={props.badge.empty ? "" : undefined}
      aria-label={label()}
      title={`${props.badge.def.name}: ${props.badge.text}`}
      aria-pressed={props.active ? "true" : "false"}
      disabled={!props.badge.filter}
      onClick={() => props.badge.filter && props.onFilter(props.badge.filter)}
    >
      <Icon
        icon={
          props.badge.option?.icon
            ? tagIcons[props.badge.option.icon]
            : propertyIcon(props.badge.def)
        }
        size={11}
      />
      <Show when={display() !== "value"}>
        <span class="property-badge-key">
          {display() === "full" ? `${props.badge.def.key}:` : props.badge.def.name}
        </span>
      </Show>
      <span class="property-badge-value">{props.badge.text}</span>
      <Show when={props.badge.count}>{(count) => <span>({count()})</span>}</Show>
    </button>
  );
}

/**
 * Compact badges for properties set to show on cards. Each one toggles a
 * `key:value` filter; past `max` the rest open in a popover.
 */
export function PropertyBadges(props: {
  note: Note;
  hidden: ReadonlySet<string>;
  max?: number;
  isActive: (term: string) => boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const badges = createMemo(() =>
    cardBadges(
      app.propertyDefinitions(),
      (def) => readProperty(props.note, def),
      propertyText,
      (tag) => props.hidden.has(normalizeTag(tag)),
    ),
  );
  const limit = () => props.max ?? 4;
  const inline = () => badges().slice(0, limit());
  const rest = () => badges().slice(limit());

  return (
    <Show when={badges().length}>
      <div class="property-badges">
        <For each={inline()} keyed={(badge) => badge.key}>
          {(badge) => (
            <Badge
              badge={badge()}
              active={!!badge().filter && props.isActive(badge().filter!)}
              onFilter={props.onFilter}
            />
          )}
        </For>
        <Show when={rest().length}>
          <Popover>
            <PopoverTrigger
              render={(part) => (
                <button
                  {...part}
                  type="button"
                  class="note-badge"
                  aria-label={`Show ${rest().length} more properties`}
                >
                  +{rest().length}
                </button>
              )}
            />
            <PopoverContent class="property-badges-popover">
              <For each={rest()} keyed={(badge) => badge.key}>
                {(badge) => (
                  <Badge
                    badge={badge()}
                    active={!!badge().filter && props.isActive(badge().filter!)}
                    onFilter={props.onFilter}
                  />
                )}
              </For>
            </PopoverContent>
          </Popover>
        </Show>
      </div>
    </Show>
  );
}
