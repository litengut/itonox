/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { Check, Copy, ExternalLink } from "lucide";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@nox/ui/Popover";
import { Select, type SelectOption } from "@nox/ui/Select";
import { fieldInput } from "@nox/ui/styles";
import { fullTime, relativeTime } from "@nox/ui/time";
import { StateDot } from "./StateDot";

/** The published site as visitors see it now. */
export type LiveSite = {
  url: string;
  state?: string;
  auto: boolean;
  publishedAt?: number;
  assets: string[];
  records: string[];
};

const updateOptions: SelectOption[] = [
  { value: "manual", label: "Manually" },
  { value: "auto", label: "On every save" },
];
const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");

function Row(props: { label: string; children: JSX.Element }) {
  return (
    <div class="flex items-center justify-between gap-3">
      <span class="text-popover-fg/70">{props.label}</span>
      {props.children}
    </div>
  );
}

/**
 * The toolbar button of a published note. Its popover shows where the site is
 * and changes who can see it; everything else is in the publish dialog.
 */
export function PublishedPopover(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  live: LiveSite;
  busy: boolean;
  status: string;
  /** Access level and domain picked here; they apply once confirmed. */
  access: string;
  accessOptions: readonly SelectOption[];
  onAccess: (access: string) => void;
  domain: string;
  domains: readonly string[];
  onDomain: (domain: string) => void;
  password: string;
  onPassword: (password: string) => void;
  /** Whether the picked access level or domain differs from the live site. */
  changed: boolean;
  /** The address the picked settings lead to. */
  address: string;
  problem: string;
  onApply: () => void;
  onCancel: () => void;
  onAuto: (auto: boolean) => void;
  onUpdate: () => void;
  onVisit: () => void;
  onUnpublish: () => void;
  onMore: () => void;
}) {
  const [copied, setCopied] = createSignal(false);
  async function copy() {
    await navigator.clipboard.writeText(props.live.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  const state = () => props.live.state || "Published";
  const included = () =>
    [
      props.live.publishedAt &&
        "Updated " + relativeTime(props.live.publishedAt, Date.now()),
      props.live.assets.length && count(props.live.assets.length, "asset"),
      props.live.records.length && count(props.live.records.length, "note"),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Popover open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <PopoverTrigger
        class="inline-flex h-7 flex-none cursor-default items-center gap-1.5 rounded-sm bg-transparent px-2.5 text-[12.5px] font-medium whitespace-nowrap text-inherit hover:bg-hover data-open:bg-hover"
        title={props.live.url}
      >
        <StateDot state={state()} />
        {state()}
      </PopoverTrigger>
      <PopoverContent
        class="flex w-[320px] flex-col gap-3 p-3"
        side="bottom"
        align="end"
        sideOffset={6}
        aria-label="Published website"
      >
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="min-w-0 flex-1 cursor-default truncate bg-transparent p-0 text-left font-medium text-inherit hover:underline"
              title={"Open " + props.live.url}
              onClick={() => props.onVisit()}
            >
              {props.live.url.replace(/^https:\/\//, "")}
            </button>
            <Button size="icon-xs" aria-label="Copy link" title="Copy link" onClick={() => void copy()}>
              <Icon icon={copied() ? Check : Copy} size={13} />
            </Button>
            <Button size="icon-xs" aria-label="Open website" title="Open website" onClick={() => props.onVisit()}>
              <Icon icon={ExternalLink} size={13} />
            </Button>
          </div>
          <Show when={included()}>
            <span
              class="text-[11.5px] text-popover-fg/60"
              title={props.live.publishedAt ? fullTime(props.live.publishedAt) : undefined}
            >
              {included()}
            </span>
          </Show>
        </div>

        <div class="flex flex-col gap-2">
          <Row label="Who can see it">
            <Select
              label="Who can see it"
              class="w-[176px]"
              value={props.access}
              options={props.accessOptions}
              disabled={props.busy}
              onChange={(access) => props.onAccess(access)}
            />
          </Row>
          <Show when={props.domains.length > 1}>
            <Row label="Domain">
              <Select
                label="Domain"
                class="w-[176px]"
                value={props.domain}
                options={props.domains.map((origin) => ({
                  value: origin,
                  label: new URL(origin).host,
                }))}
                disabled={props.busy}
                onChange={(domain) => props.onDomain(domain)}
              />
            </Row>
          </Show>
          <Row label="Update">
            <Select
              label="Update"
              class="w-[176px]"
              value={props.live.auto ? "auto" : "manual"}
              options={updateOptions}
              disabled={props.busy}
              onChange={(value) => props.onAuto(value === "auto")}
            />
          </Row>
        </div>

        <Show when={props.changed}>
          <form
            class="flex flex-col gap-2 rounded-sm bg-field p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              props.onApply();
            }}
          >
            <Show when={props.access === "Password"}>
              <input
                type="password"
                class={fieldInput}
                aria-label="Website password"
                placeholder="Password, at least 12 characters"
                value={props.password}
                onInput={(e) => props.onPassword(e.currentTarget.value)}
              />
            </Show>
            <Show
              when={!props.problem}
              fallback={<span class="text-[12px] text-danger">{props.problem}</span>}
            >
              <Show when={props.address !== props.live.url}>
                <span class="text-[12px] leading-[1.45] wrap-anywhere">
                  New address: {props.address.replace(/^https:\/\//, "")}. The current link stops working.
                </span>
              </Show>
            </Show>
            <div class="flex justify-end gap-1.5">
              <Button size="xs" type="button" disabled={props.busy} onClick={() => props.onCancel()}>
                Cancel
              </Button>
              <Button
                size="xs"
                type="submit"
                variant="primary"
                disabled={
                  props.busy ||
                  !!props.problem ||
                  (props.access === "Password" && props.password.length < 12)
                }
              >
                Apply
              </Button>
            </div>
          </form>
        </Show>

        <Show when={!props.changed && state() !== "Published"}>
          <Button size="sm" variant="primary" disabled={props.busy} onClick={() => props.onUpdate()}>
            Publish changes
          </Button>
        </Show>
        <Show when={props.busy || props.status}>
          <span role="status" class="text-[12px] leading-[1.45] text-popover-fg/70 wrap-anywhere">
            {props.busy ? "Working…" : props.status}
          </span>
        </Show>

        <div class="-mx-3 -mb-3 flex justify-between border-t border-separator px-1.5 py-1.5">
          <Button size="xs" disabled={props.busy} onClick={() => props.onMore()}>
            More options…
          </Button>
          <Button size="xs" class="text-danger" disabled={props.busy} onClick={() => props.onUnpublish()}>
            Unpublish
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
