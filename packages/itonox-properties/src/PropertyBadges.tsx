/** @jsxImportSource @solidjs/web */
import { createMemo, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import type { Note } from "@itonox/core/notes";
import { Dynamic } from "@solidjs/web";
import type { PropertyEntry } from "@itonox/core/properties";
import { Popover, PopoverContent, PopoverTrigger } from "@itonox/ui/Popover";
import { Icon } from "@itonox/ui/Icon";
import { cardBadges, type PropertyBadge } from "./badges";
import { propertyIcon } from "./propertySettingsModel";
import "@itonox/property-types/properties.css";

function Badge(props: {
  badge: PropertyBadge;
  note: Note;
  active: boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const property = () => props.badge.property;
  const label = () =>
    props.badge.empty
      ? `${property().name} is empty`
      : `Filter by ${property().name} ${props.badge.text}`;
  return (
    <button
      type="button"
      class="note-badge property-badge"
      data-empty={props.badge.empty ? "" : undefined}
      aria-label={label()}
      title={`${property().name}: ${props.badge.text}`}
      aria-pressed={props.active ? "true" : "false"}
      disabled={!props.badge.filter}
      onClick={() => props.badge.filter && props.onFilter(props.badge.filter)}
    >
      <Icon icon={propertyIcon(app.properties, property())} size={11} />
      <span class="property-badge-key">{property().name}</span>
      <span class="property-badge-value">
        <Show when={props.badge.value !== undefined} fallback={props.badge.text}>
          <Dynamic
            component={property().render(property().type)}
            note={props.note}
            property={property()}
            value={props.badge.value}
            place="card"
          />
        </Show>
      </span>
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
  /** Properties to consider (default: the whole catalog); `cardBadges` keeps those shown on cards. */
  entries?: readonly PropertyEntry[];
  max?: number;
  isActive: (term: string) => boolean;
  onFilter: (term: string) => void;
}) {
  const app = useApp();
  const badges = createMemo(() =>
    cardBadges(app.properties, props.entries ?? app.properties.visible(), props.note),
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
              note={props.note}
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
                    note={props.note}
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
