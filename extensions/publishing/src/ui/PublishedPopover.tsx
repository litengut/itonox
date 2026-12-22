/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import {
  ArrowUpRight,
  Check,
  CircleCheck,
  Copy,
  Eye,
  Globe,
  LoaderCircle,
  RefreshCw,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide";
import { Button } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@nox/ui/Popover";
import { Select, type SelectOption } from "@nox/ui/Select";
import { fieldInput, spin } from "@nox/ui/styles";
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
/** An address without its scheme. */
const bare = (url: string) => url.replace(/^https:\/\//, "");

/** A select that reads as the value at the end of its row. */
const rowSelect =
  "-mr-1.5 h-7 max-w-[190px] flex-none gap-1.5 bg-transparent px-2 font-medium hover:bg-field-hover";

/** One setting in the grouped list: icon, name and its select. */
function Row(props: { icon: IconNode; label: string; children: JSX.Element }) {
  return (
    <div class="flex h-10 items-center gap-2.5 px-3 not-first:border-t not-first:border-separator">
      <Icon icon={props.icon} size={15} class="flex-none text-popover-fg/55" />
      <span class="flex-1">{props.label}</span>
      {props.children}
    </div>
  );
}

/** A small picture of the site: the real page, scaled down and not clickable. */
function Thumbnail(props: { src: string; failed: boolean; onVisit: () => void }) {
  return (
    <button
      type="button"
      aria-label="Open website"
      class="group/thumb relative block h-[136px] w-full flex-none cursor-default overflow-hidden border-0 border-b border-separator bg-dots p-0 text-popover-fg outline-none"
      onClick={() => props.onVisit()}
    >
      <span class="absolute inset-x-6 top-5 -bottom-2 flex flex-col overflow-hidden rounded-t-md bg-surface text-surface-fg shadow-[0_0_0_1px_var(--border),0_10px_28px_-8px_oklch(0_0_0/28%)] transition-[translate] duration-220 ease-out group-hover/thumb:-translate-y-1 group-focus-visible/thumb:-translate-y-1">
        <span class="flex h-4 flex-none items-center gap-[3px] border-b border-border px-2" aria-hidden="true">
          <i class="size-[5px] rounded-full bg-current/18" />
          <i class="size-[5px] rounded-full bg-current/18" />
          <i class="size-[5px] rounded-full bg-current/18" />
        </span>
        <Show
          when={props.src}
          fallback={
            <span class="grid flex-1 place-items-center pb-2 text-surface-muted">
              <Icon
                icon={props.failed ? Globe : LoaderCircle}
                size={18}
                class={props.failed ? "opacity-50" : spin}
              />
            </span>
          }
        >
          {/* 1024px wide, scaled to the sheet: 292 / 1024. */}
          <iframe
            class="pointer-events-none h-[440px] w-[1024px] flex-none origin-top-left scale-[0.2852] animate-fade-in border-0"
            title="Website preview"
            aria-hidden="true"
            tabindex={-1}
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            src={props.src}
          />
        </Show>
      </span>
      <span class="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-popover text-popover-fg opacity-0 shadow-active transition-opacity duration-160 group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100">
        <Icon icon={ArrowUpRight} size={13} />
      </span>
    </button>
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
  title: string;
  /** Address of the built page for the thumbnail; "" while it builds. */
  preview: string;
  busy: boolean;
  /** The result of the last action, and whether it is an error. */
  status: string;
  failed: boolean;
  /** Access level and domain picked here; they apply once confirmed. */
  access: string;
  accessOptions: readonly SelectOption[];
  onAccess: (access: string) => void;
  domain: string;
  domains: readonly SelectOption[];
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
  const pending = () => state() !== "Published";
  const url = () => new URL(props.live.url);
  const facts = () =>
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
        class="scroll-on-move flex w-[340px] flex-col p-0!"
        side="bottom"
        align="end"
        sideOffset={6}
        aria-label="Published website"
        initialFocus="content"
      >
        <Thumbnail
          src={props.preview}
          failed={props.failed}
          onVisit={() => props.onVisit()}
        />

        <div class="flex flex-col gap-3 p-3.5">
          <div class="flex flex-col gap-0.5">
            <strong class="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em]">
              {props.title}
            </strong>
            <Show when={facts()}>
              <span
                class="text-[11.5px] text-popover-fg/55"
                title={props.live.publishedAt ? fullTime(props.live.publishedAt) : undefined}
              >
                {facts()}
              </span>
            </Show>
          </div>

          <div class="flex h-9 items-center gap-0.5 rounded-md bg-field pr-1.5 pl-3">
            <span class="min-w-0 flex-1 truncate text-[12.5px] text-popover-fg/55" title={props.live.url}>
              {url().host}
              <span class="font-medium text-popover-fg">{url().pathname}</span>
            </span>
            <Button
              size="icon-xs"
              class="size-6"
              aria-label={copied() ? "Link copied" : "Copy link"}
              title="Copy link"
              onClick={() => void copy()}
            >
              <Icon icon={copied() ? Check : Copy} size={13} class={copied() ? "text-success" : undefined} />
            </Button>
            <Button
              size="icon-xs"
              class="size-6"
              aria-label="Open in browser"
              title="Open in browser"
              onClick={() => props.onVisit()}
            >
              <Icon icon={ArrowUpRight} size={15} />
            </Button>
          </div>

          <div class="overflow-hidden rounded-md bg-field">
            <Row icon={Eye} label="Access">
              <Select
                label="Who can see it"
                class={rowSelect}
                value={props.access}
                options={props.accessOptions}
                disabled={props.busy}
                onChange={(access) => props.onAccess(access)}
              />
            </Row>
            <Show when={props.domains.length > 1}>
              <Row icon={Globe} label="Domain">
                <Select
                  label="Domain"
                  class={rowSelect}
                  value={props.domain}
                  options={props.domains}
                  disabled={props.busy}
                  onChange={(domain) => props.onDomain(domain)}
                />
              </Row>
            </Show>
            <Row icon={RefreshCw} label="Updates">
              <Select
                label="Updates"
                class={rowSelect}
                value={props.live.auto ? "auto" : "manual"}
                options={updateOptions}
                disabled={props.busy}
                onChange={(value) => props.onAuto(value === "auto")}
              />
            </Row>
          </div>

          <Show when={props.changed}>
            <form
              class="flex animate-folder-in flex-col gap-2.5 rounded-md bg-accent-soft p-3 inset-ring inset-ring-accent/25"
              onSubmit={(e) => {
                e.preventDefault();
                props.onApply();
              }}
            >
              <Show
                when={!props.problem}
                fallback={<span class="text-[12px] text-danger">{props.problem}</span>}
              >
                <Show
                  when={props.address !== props.live.url}
                  fallback={<span class="text-[12px]">The address stays the same.</span>}
                >
                  <div class="flex flex-col gap-0.5 text-[12px] leading-[1.45]">
                    <span class="font-medium wrap-anywhere">{bare(props.address)}</span>
                    <span class="text-popover-fg/65">
                      New address. The current link stops working.
                    </span>
                  </div>
                </Show>
              </Show>
              <Show when={props.access === "Password"}>
                <input
                  type="password"
                  class={cn(fieldInput, "bg-surface text-surface-fg inset-ring-border hover:bg-surface")}
                  aria-label="Website password"
                  placeholder="Password, at least 12 characters"
                  value={props.password}
                  onInput={(e) => props.onPassword(e.currentTarget.value)}
                />
              </Show>
              <div class="grid grid-cols-2 gap-2">
                <Button size="sm" type="button" variant="secondary" disabled={props.busy} onClick={() => props.onCancel()}>
                  Cancel
                </Button>
                <Button
                  size="sm"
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

          <Show when={!props.changed && pending()}>
            <Button size="md" variant="primary" disabled={props.busy} onClick={() => props.onUpdate()}>
              Publish changes
            </Button>
          </Show>

          <Show when={props.busy || props.status}>
            <div role="status" class="flex animate-folder-in items-start gap-2 px-0.5 text-[12px] leading-[1.45]">
              <Icon
                icon={props.busy ? LoaderCircle : props.failed ? TriangleAlert : CircleCheck}
                size={14}
                class={cn(
                  "mt-px flex-none",
                  props.busy
                    ? cn(spin, "text-popover-fg/55")
                    : props.failed
                      ? "text-danger"
                      : "text-success",
                )}
              />
              <span class="min-w-0 wrap-anywhere">{props.busy ? "Working…" : props.status}</span>
            </div>
          </Show>
        </div>

        <div class="flex justify-between border-t border-separator p-1.5">
          <Button size="sm" class="text-popover-fg/75" disabled={props.busy} onClick={() => props.onMore()}>
            <Icon icon={SlidersHorizontal} size={13} />
            All settings
          </Button>
          <Button
            size="sm"
            class="text-popover-fg/75 hover:bg-danger-soft hover:text-danger!"
            disabled={props.busy}
            onClick={() => props.onUnpublish()}
          >
            Unpublish
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
