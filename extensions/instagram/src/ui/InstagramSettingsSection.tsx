/** @jsxImportSource @solidjs/web */
import { promptModels, providerMeta } from "@itonox/agent/models";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { alert } from "@itonox/ui/styles";
import { fullTime, relativeTime } from "@itonox/ui/time";
import { Bookmark, RefreshCw } from "lucide";
import { For, Show, createSignal } from "solid-js";
import type { InstagramState } from "../state";
import type { TranscriptionBackend, WebSearchMode } from "../types";

const selectClass =
  "h-8 w-full rounded-md border border-border bg-surface-1 px-2.5 text-xs text-ink outline-none focus:border-accent";

function ModelSelect(props: {
  id: string;
  label: string;
  hint: string;
  value: string;
  localModels: readonly string[];
  allowOff?: boolean;
  allowLocal?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const providers = ["claude", "antigravity", "codex"] as const;
  const knownValues = () => {
    const set = new Set<string>();
    if (props.allowOff) set.add("off");
    if (props.allowLocal !== false) {
      for (const m of props.localModels) set.add(`local:${m}`);
    }
    for (const m of promptModels) set.add(`cloud:${m.value}`);
    return set;
  };

  return (
    <div class="flex flex-col gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <label for={props.id} class="text-xs font-medium text-ink">
          {props.label}
        </label>
        <span class="text-[11px] text-surface-muted">{props.hint}</span>
      </div>
      <select
        id={props.id}
        class={selectClass}
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      >
        <Show when={props.allowOff}>
          <option value="off">Off (skip this step)</option>
        </Show>
        <Show when={!knownValues().has(props.value) && props.value}>
          <option value={props.value}>{props.value} (custom)</option>
        </Show>
        <Show when={props.allowLocal !== false && props.localModels.length > 0}>
          <optgroup label="Local (Ollama — Free)">
            <For each={props.localModels}>
              {(model) => <option value={`local:${model}`}>Local · {model}</option>}
            </For>
          </optgroup>
        </Show>
        <For each={providers}>
          {(provider) => (
            <optgroup label={`Cloud · ${providerMeta[provider].label}`}>
              <For each={promptModels.filter((m) => m.provider === provider)}>
                {(model) => (
                  <option value={`cloud:${model.value}`}>
                    {providerMeta[provider].label} · {model.label}
                  </option>
                )}
              </For>
            </optgroup>
          )}
        </For>
      </select>
    </div>
  );
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatUsd(usd: number): string {
  if (usd <= 0) return "$0";
  if (usd < 0.01) return `~$${usd.toFixed(4)}`;
  return `~$${usd.toFixed(3)}`;
}

function ToolBadge(props: { label: string; ok: boolean }) {
  return (
    <span
      class={[
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        props.ok
          ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
          : "bg-field-hover text-surface-muted",
      ].join(" ")}
    >
      <span
        class={[
          "size-1.5 rounded-full",
          props.ok ? "bg-emerald-500" : "bg-surface-muted/60",
        ].join(" ")}
      />
      {props.label}
    </span>
  );
}

export function InstagramSettingsSection(props: { state: InstagramState }) {
  const ig = props.state;
  const [showCookieBox, setShowCookieBox] = createSignal(false);
  const [cookieInput, setCookieInput] = createSignal("");
  void ig.refreshStatus();

  const current = () => ig.status();
  const rows = () => ig.queueRows();
  const activeRows = () =>
    rows().filter((row) => Boolean(ig.activeJobs()[row.noteId]));
  const settings = () => current()?.settings;
  const tools = () => current()?.tools;
  const localModels = () => tools()?.ollamaModels ?? [];
  const queueCounts = () => {
    const items = rows();
    const active = ig.activeJobs();
    let queued = 0;
    let processing = 0;
    let analyzed = 0;
    let failed = 0;
    let skipped = 0;
    for (const item of items) {
      if (active[item.noteId]) processing++;
      else if (item.status === "queued" || item.status === "processing") queued++;
      else if (item.status === "analyzed") analyzed++;
      else if (item.status === "failed") failed++;
      else if (item.status === "skipped") skipped++;
    }
    return { total: items.length, queued, processing, analyzed, failed, skipped };
  };
  const usageTotals = () => {
    let cloudIn = 0;
    let cloudOut = 0;
    let localTokens = 0;
    let usd = 0;
    let tracked = 0;
    for (const item of rows()) {
      const u = item.link.usage;
      if (!u) continue;
      tracked++;
      cloudIn += u.cloudInput;
      cloudOut += u.cloudOutput;
      localTokens += u.localInput + u.localOutput;
      usd += u.estimatedUsd;
    }
    return { cloudIn, cloudOut, localTokens, usd, tracked };
  };

  const accountDetail = () => {
    const s = current();
    if (!s) return "Pull saved Reels & posts, analyze with local/cloud AI, and create tagged notes.";
    if (!s.connected) return "Not connected. Sign in to pull your saved Instagram posts and Reels.";
    return s.username
      ? `Connected as @${s.username} · Videos stream on demand (zero MP4s stored on disk)`
      : "Connected to Instagram · Videos stream on demand (zero MP4s stored on disk)";
  };

  return (
    <div class="flex flex-col gap-3">
      {/* Account & Sync */}
      <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
        <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <div class="grid size-[34px] flex-none place-items-center rounded-md bg-field-hover text-surface-muted">
              <Icon icon={Bookmark} size={17} />
            </div>
            <div class="min-w-0">
              <h2 class="text-[13.5px] font-semibold">Instagram saves</h2>
              <p class="m-0 text-xs text-surface-muted">{accountDetail()}</p>
            </div>
          </div>
          <div class="inline-flex flex-wrap items-center gap-2">
            <Show
              when={current()?.connected}
              fallback={
                <Button
                  size="sm"
                  disabled={ig.busy()}
                  onClick={() => {
                    setShowCookieBox(true);
                    void ig.openLoginInBrowser();
                  }}
                >
                  Log in in browser
                </Button>
              }
            >
              <Button
                size="sm"
                variant="outline"
                disabled={ig.busy()}
                onClick={() => void ig.disconnect()}
              >
                Disconnect
              </Button>
              <Button size="sm" disabled={ig.busy()} onClick={() => void ig.sync()}>
                {ig.busy() ? "Fetching…" : "Sync saves"}
              </Button>
            </Show>
          </div>
        </div>

        <Show when={!current()?.connected && showCookieBox()}>
          <div class="flex flex-col gap-2 border-t border-separator px-[18px] py-3">
            <p class="m-0 text-xs text-surface-muted">
              After signing in in your browser, open DevTools → Application → Cookies →{" "}
              <code>instagram.com</code> and copy <code>sessionid</code> (or paste the full{" "}
              <code>Cookie</code> header).
            </p>
            <div class="flex items-center gap-2">
              <input
                type="password"
                class={selectClass}
                placeholder="Paste Instagram sessionid cookie…"
                value={cookieInput()}
                disabled={ig.busy()}
                onInput={(event) => setCookieInput(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void ig.connectWithCookie(cookieInput()).then(() => {
                      if (ig.status()?.connected) {
                        setCookieInput("");
                        setShowCookieBox(false);
                      }
                    });
                  }
                }}
              />
              <Button
                size="sm"
                disabled={ig.busy() || !cookieInput().trim()}
                onClick={() =>
                  void ig.connectWithCookie(cookieInput()).then(() => {
                    if (ig.status()?.connected) {
                      setCookieInput("");
                      setShowCookieBox(false);
                    }
                  })
                }
              >
                Connect
              </Button>
            </div>
          </div>
        </Show>

        <Show when={activeRows().length > 0}>
          <div class="flex flex-col gap-2 border-t border-separator px-[18px] py-3">
            <div class="text-[11px] font-semibold uppercase tracking-wide text-surface-muted">
              Processing now ({activeRows().length})
            </div>
            <For each={activeRows()}>
              {(row) => {
                const job = () => ig.activeJobs()[row.noteId];
                const elapsedSec = () => {
                  const started = job()?.startedAt;
                  if (!started) return 0;
                  return Math.max(0, Math.floor((ig.clock() - started) / 1000));
                };
                const pct = () => {
                  const j = job();
                  if (!j || !j.totalSteps) return 15;
                  return Math.min(100, Math.max(10, Math.round((j.stepIndex / j.totalSteps) * 100)));
                };
                return (
                  <div class="rounded-md border border-border bg-surface-1 px-3 py-2.5">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex min-w-0 items-center gap-2">
                        <span class="size-2 flex-none animate-pulse rounded-full bg-accent" />
                        <span class="truncate text-xs font-semibold text-ink">
                          {row.title}
                        </span>
                        <span class="flex-none text-[11px] text-surface-muted">
                          @{row.link.author}
                        </span>
                      </div>
                      <div class="flex flex-none items-center gap-2">
                        <span class="font-mono text-[11px] text-surface-muted">
                          {elapsedSec()}s
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => ig.openNote(row.noteId)}
                        >
                          Open
                        </Button>
                      </div>
                    </div>

                    <div class="mt-2 h-1 w-full overflow-hidden rounded-full bg-field-hover">
                      <div
                        class="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${pct()}%` }}
                      />
                    </div>

                    <div class="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span class="font-medium text-ink">
                        {job()?.message || "Processing…"}
                      </span>
                      <span class="text-surface-muted">
                        Step {job()?.stepIndex ?? 1}/{job()?.totalSteps ?? 5}
                      </span>
                    </div>

                    <Show when={job()?.activity}>
                      {(act) => (
                        <div class="mt-1 truncate rounded bg-field-hover/70 px-2 py-1 font-mono text-[10.5px] text-ink/90">
                          ▸ {act()}
                        </div>
                      )}
                    </Show>

                    <Show when={(job()?.recentSteps?.length ?? 0) > 1}>
                      <div class="mt-1.5 flex flex-col gap-0.5 border-l-2 border-separator pl-2">
                        <For each={job()!.recentSteps!.slice(-3)}>
                          {(step) => (
                            <div class="truncate text-[10.5px] text-surface-muted">
                              {step}
                            </div>
                          )}
                        </For>
                      </div>
                    </Show>

                    <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Show when={job()?.model}>
                        {(m) => (
                          <span class="rounded bg-field-hover px-1.5 py-0.5 text-[10.5px] text-ink">
                            {m()}
                          </span>
                        )}
                      </Show>
                      <Show when={job()?.framesCount !== undefined}>
                        <span class="rounded bg-field-hover px-1.5 py-0.5 text-[10.5px] text-surface-muted">
                          {job()!.framesCount} frames
                        </span>
                      </Show>
                      <Show when={job()?.commentsCount !== undefined}>
                        <span class="rounded bg-field-hover px-1.5 py-0.5 text-[10.5px] text-surface-muted">
                          {job()!.commentsCount} comments
                        </span>
                      </Show>
                      <Show when={(job()?.transcriptChars ?? 0) > 0}>
                        <span class="rounded bg-field-hover px-1.5 py-0.5 text-[10.5px] text-surface-muted">
                          Audio transcript ({job()!.transcriptChars} chars)
                        </span>
                      </Show>
                      <Show when={(job()?.locationsFound ?? 0) > 0}>
                        <span class="rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] text-emerald-600 dark:text-emerald-400">
                          {job()!.locationsFound} location{job()!.locationsFound === 1 ? "" : "s"}
                        </span>
                      </Show>
                      <Show when={(job()?.productsFound ?? 0) > 0}>
                        <span class="rounded bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] text-amber-600 dark:text-amber-400">
                          {job()!.productsFound} product{job()!.productsFound === 1 ? "" : "s"}
                        </span>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-[18px] py-3">
          <div class="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={ig.busy()}
              onClick={() => ig.promptImportUrl()}
            >
              Import URL…
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={ig.busy()}
              onClick={() => void ig.importExportFile()}
            >
              Import saved_posts.json…
            </Button>
          </div>
          <Show when={current()?.lastSyncedAt}>
            {(ts) => (
              <span class="text-xs text-surface-muted" title={fullTime(ts())}>
                Last synced {relativeTime(ts(), Date.now())}
              </span>
            )}
          </Show>
        </div>

        <Show when={ig.error() || current()?.lastError}>
          <div class="border-t border-separator px-[18px] py-3">
            <div class={alert("danger")} role="alert">
              {ig.error() || current()?.lastError}
            </div>
          </div>
        </Show>
      </section>

      {/* Note-derived Processing Queue */}
      <Show when={queueCounts().total > 0}>
        <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-separator px-[18px] py-3">
            <div>
              <h3 class="text-[13px] font-semibold">Instagram notes &amp; queue</h3>
              <p class="m-0 text-xs text-surface-muted">
                {queueCounts().processing > 0 ? `${queueCounts().processing} processing · ` : ""}
                {queueCounts().queued} queued · {queueCounts().analyzed} processed
                {queueCounts().skipped > 0 ? ` · ${queueCounts().skipped} skipped` : ""}
                {queueCounts().failed > 0 ? ` · ${queueCounts().failed} failed` : ""}
                {ig.paused() ? " · Paused" : ""}
              </p>
              <Show when={usageTotals().tracked > 0}>
                <p class="m-0 mt-0.5 text-[11px] text-surface-muted">
                  AI usage ({usageTotals().tracked} tracked):{" "}
                  {usageTotals().cloudIn + usageTotals().cloudOut > 0
                    ? `${formatTokens(usageTotals().cloudIn)} in · ${formatTokens(usageTotals().cloudOut)} out (${formatUsd(usageTotals().usd)} · ${formatUsd(usageTotals().usd / usageTotals().tracked)}/Reel)`
                    : "0 cloud tokens"}
                  {usageTotals().localTokens > 0
                    ? ` · Local ${formatTokens(usageTotals().localTokens)} tok ($0)`
                    : ""}
                </p>
              </Show>
            </div>
            <div class="inline-flex flex-wrap items-center gap-1.5">
              <Show
                when={ig.paused() || (!ig.working() && queueCounts().queued > 0)}
                fallback={
                  <Show when={ig.working()}>
                    <Button size="sm" variant="outline" onClick={() => void ig.pauseQueue()}>
                      Pause
                    </Button>
                  </Show>
                }
              >
                <Button size="sm" onClick={() => ig.resumeQueue()}>
                  {ig.paused() ? "Resume" : "Process queued"}
                </Button>
              </Show>
              <Show when={queueCounts().failed > 0}>
                <Button size="sm" variant="outline" onClick={() => ig.retryFailed()}>
                  Retry failed
                </Button>
              </Show>
            </div>
          </div>

          <div class="flex max-h-72 flex-col divide-y divide-separator overflow-y-auto">
            <For each={rows()}>
              {(row) => {
                const job = () => ig.activeJobs()[row.noteId];
                const isRunning = () => Boolean(job());
                const effectiveStatus = () =>
                  !isRunning() && row.status === "processing" ? "queued" : row.status;
                const dotClass = () =>
                  effectiveStatus() === "analyzed"
                    ? "bg-emerald-500"
                    : isRunning()
                      ? "bg-accent animate-pulse"
                      : effectiveStatus() === "failed"
                        ? "bg-danger"
                        : effectiveStatus() === "skipped"
                          ? "bg-slate-400/70"
                          : "bg-surface-muted/50";
                return (
                  <div class="flex items-center justify-between gap-3 px-[18px] py-2.5">
                    <div class="flex min-w-0 flex-1 items-start gap-2.5">
                      <span class={`mt-1.5 size-2 flex-none rounded-full ${dotClass()}`} />
                      <div class="min-w-0 flex-1">
                        <div class="truncate text-xs font-medium text-ink">
                          {row.title}
                        </div>
                        <div class="truncate text-[11px] text-surface-muted">
                          {isRunning()
                            ? job()?.message || "Processing…"
                            : effectiveStatus() === "queued"
                              ? `Queued · @${row.link.author}`
                              : effectiveStatus() === "analyzed"
                                ? `Processed · @${row.link.author}${row.link.location ? ` · ${row.link.location}` : ""}${
                                    row.link.usage
                                      ? row.link.usage.cloudInput + row.link.usage.cloudOutput > 0
                                        ? ` · ${formatTokens(row.link.usage.cloudInput + row.link.usage.cloudOutput)} tok (${formatUsd(row.link.usage.estimatedUsd)})`
                                        : " · Local ($0)"
                                      : ""
                                  }`
                                : effectiveStatus() === "skipped"
                                  ? `Skipped · @${row.link.author}`
                                  : row.link.error || "Failed"}
                        </div>
                      </div>
                    </div>
                    <div class="inline-flex flex-none items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => ig.openNote(row.noteId)}
                      >
                        Open
                      </Button>
                      <Show when={effectiveStatus() === "queued" || effectiveStatus() === "failed"}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => ig.skipNote(row.noteId)}
                        >
                          Skip
                        </Button>
                      </Show>
                      <Show when={effectiveStatus() === "skipped"}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => ig.reanalyzeNote(row.noteId)}
                        >
                          Queue
                        </Button>
                      </Show>
                      <Show when={effectiveStatus() === "failed"}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => ig.retryFailed(row.noteId)}
                        >
                          Retry
                        </Button>
                      </Show>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </section>
      </Show>

      {/* AI Models & Local Tools */}
      <Show when={settings()}>
        {(s) => (
          <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
            <div class="flex items-center justify-between gap-3 border-b border-separator px-[18px] py-3">
              <div>
                <h3 class="text-[13px] font-semibold">Models &amp; Pipeline</h3>
                <p class="m-0 text-xs text-surface-muted">
                  Pick local (Ollama, free) or cloud models (Claude Code, Antigravity, Codex) for each step.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={ig.busy()}
                onClick={() => void ig.refreshStatus()}
                title="Refresh detected Ollama models and local tools"
              >
                <Icon icon={RefreshCw} size={13} />
              </Button>
            </div>

            <div class="flex flex-col gap-3.5 px-[18px] py-3.5">
              <ModelSelect
                id="ig-vision-model"
                label="Vision / Frame recognition"
                hint="Reads on-screen text, products & places in Reels"
                value={s().visionModel}
                localModels={localModels()}
                allowOff
                disabled={ig.busy()}
                onChange={(visionModel) => void ig.saveSettings({ visionModel })}
              />

              <ModelSelect
                id="ig-analysis-model"
                label="Note analysis & tagging"
                hint="Summarizes, extracts locations/products & picks tags"
                value={s().analysisModel}
                localModels={localModels()}
                disabled={ig.busy()}
                onChange={(analysisModel) => void ig.saveSettings({ analysisModel })}
              />

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ModelSelect
                  id="ig-search-model"
                  label="Web search model"
                  hint="Uses built-in search for products & places"
                  value={s().searchModel}
                  localModels={[]}
                  allowLocal={false}
                  disabled={ig.busy() || s().searchMode === "off"}
                  onChange={(searchModel) => void ig.saveSettings({ searchModel })}
                />

                <div class="flex flex-col gap-1">
                  <div class="flex items-baseline justify-between gap-2">
                    <label for="ig-search-mode" class="text-xs font-medium text-ink">
                      When to run web search
                    </label>
                    <span class="text-[11px] text-surface-muted">Saves cloud quota</span>
                  </div>
                  <select
                    id="ig-search-mode"
                    class={selectClass}
                    value={s().searchMode}
                    disabled={ig.busy()}
                    onChange={(event) =>
                      void ig.saveSettings({
                        searchMode: event.currentTarget.value as WebSearchMode,
                      })
                    }
                  >
                    <option value="auto">Auto (only when products or places need lookup)</option>
                    <option value="always">Always search every save</option>
                    <option value="off">Off (no cloud web search)</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="flex flex-col gap-1">
                  <label for="ig-transcription" class="text-xs font-medium text-ink">
                    Local audio transcription
                  </label>
                  <select
                    id="ig-transcription"
                    class={selectClass}
                    value={s().transcription}
                    disabled={ig.busy()}
                    onChange={(event) =>
                      void ig.saveSettings({
                        transcription: event.currentTarget.value as TranscriptionBackend,
                      })
                    }
                  >
                    <option value="auto">Auto (Whisper CLI → uvx mlx-whisper → macOS Speech)</option>
                    <option value="mlx-whisper">mlx-whisper via uvx (Apple Silicon)</option>
                    <option value="whisper-cli">Local whisper / mlx_whisper CLI</option>
                    <option value="macos-speech">macOS Speech Recognition</option>
                    <option value="off">Off</option>
                  </select>
                </div>

                <div class="flex flex-col gap-1">
                  <div class="flex items-baseline justify-between gap-2">
                    <label for="ig-concurrency" class="text-xs font-medium text-ink">
                      Parallel workers
                    </label>
                    <span class="text-[11px] text-surface-muted">1–6 at once</span>
                  </div>
                  <select
                    id="ig-concurrency"
                    class={selectClass}
                    value={String(s().concurrency ?? 3)}
                    onChange={(event) => {
                      const val = Number(event.currentTarget.value);
                      if (Number.isFinite(val) && val >= 1 && val <= 6) {
                        void ig.saveSettings({ concurrency: val });
                      }
                    }}
                  >
                    <option value="1">1 (one by one)</option>
                    <option value="2">2 in parallel</option>
                    <option value="3">3 in parallel (recommended)</option>
                    <option value="4">4 in parallel</option>
                    <option value="5">5 in parallel</option>
                    <option value="6">6 in parallel</option>
                  </select>
                </div>

                <div class="flex flex-col gap-1">
                  <div class="flex items-baseline justify-between gap-2">
                    <label for="ig-max-items" class="text-xs font-medium text-ink">
                      Max saves per sync
                    </label>
                    <span class="text-[11px] text-surface-muted">0 = all saves</span>
                  </div>
                  <input
                    id="ig-max-items"
                    type="number"
                    min={0}
                    max={5000}
                    class={selectClass}
                    value={s().maxItemsPerSync}
                    disabled={ig.busy()}
                    onChange={(event) => {
                      const val = Number(event.currentTarget.value);
                      if (Number.isFinite(val) && val >= 0 && val <= 5000) {
                        void ig.saveSettings({ maxItemsPerSync: Math.round(val) });
                      }
                    }}
                  />
                </div>
              </div>

              <Show when={current()?.connected}>
                <div class="flex flex-col gap-1">
                  <div class="flex items-center justify-between gap-2">
                    <label for="ig-collection" class="text-xs font-medium text-ink">
                      Instagram collection
                    </label>
                    <button
                      type="button"
                      class="text-[11px] text-accent hover:underline"
                      onClick={() => void ig.refreshCollections()}
                    >
                      Refresh collections
                    </button>
                  </div>
                  <select
                    id="ig-collection"
                    class={selectClass}
                    value={s().selectedCollectionId}
                    disabled={ig.busy()}
                    onChange={(event) =>
                      void ig.saveSettings({
                        selectedCollectionId: event.currentTarget.value,
                      })
                    }
                  >
                    <option value="">All saved posts</option>
                    <For each={current()?.collections ?? []}>
                      {(col) => (
                        <option value={col.id}>
                          {col.name}
                          {col.count !== undefined ? ` (${col.count})` : ""}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </Show>

              <Show when={tools()}>
                {(t) => (
                  <div class="flex flex-wrap items-center gap-1.5 border-t border-separator pt-3">
                    <ToolBadge
                      label={
                        t().ollamaReachable
                          ? `Ollama (${t().ollamaModels.length} local)`
                          : "Ollama offline"
                      }
                      ok={t().ollamaReachable}
                    />
                    <ToolBadge label="ffmpeg" ok={t().ffmpeg} />
                    <ToolBadge label="uvx mlx-whisper" ok={t().uv} />
                    <ToolBadge label="whisper CLI" ok={t().whisperCli} />
                    <ToolBadge label="macOS Speech" ok={t().swift} />
                  </div>
                )}
              </Show>
            </div>
          </section>
        )}
      </Show>
    </div>
  );
}
