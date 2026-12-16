import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { Note } from "@itonox/core/notes";
import type { PropertyCatalog } from "@itonox/core/properties";
import { runQueryPipeline, type QueryPipelineResult } from "./pipeline";
import type { SemanticBridge, SemanticHit, SemanticStatus } from "./semantic";
import { semanticVersionSignal } from "./semanticIndex";
import { lastOpenedSignal, type LastOpened } from "./timeTags";
import { parseUnifiedQuery, type ParseUnifiedOptions } from "./unifiedQuery";

export type SearchSessionOptions = {
  query: Accessor<string>;
  notes: Accessor<readonly Note[]>;
  catalog: PropertyCatalog;
  /** Optional local semantic bridge (omitted in plain browsers / tests). */
  semantic?: SemanticBridge;
  /** Reactive bump whenever the semantic index finishes updating. */
  semanticVersion?: Accessor<number>;
  /** Reactive opened-note timestamps. */
  opened?: Accessor<LastOpened>;
  /** Reactive day key so relative dates re-evaluate at midnight. */
  today?: Accessor<string>;
  /** Parser options (e.g. `allowCommandPrefix: true` for Cmd+K). */
  parseOptions?: ParseUnifiedOptions | Accessor<ParseUnifiedOptions>;
  /** Debounce delay in ms before triggering semantic retrieval (default 180). */
  debounceMs?: number;
};

export type SearchSession = {
  parsed: Accessor<QueryPipelineResult["parsed"]>;
  pipeline: Accessor<QueryPipelineResult>;
  semanticPending: Accessor<boolean>;
  semanticStatus: Accessor<SemanticStatus | undefined>;
};

/**
 * Shared reactive search session consumed by both the Sidebar and Cmd+K.
 *
 * - Evaluates structured filters synchronously and shows lexical matches
 *   immediately.
 * - Debounces local semantic retrieval and passes only `eligibleIds` (notes
 *   that passed structured filters) BEFORE top-K selection.
 * - Skips semantic retrieval completely for filter-only or empty queries.
 * - Ignores stale semantic responses when the search phrase or filter changes,
 *   and reuses the current semantic hits when only `sort:` / `group:` / `limit:`
 *   change!
 */
export function createSearchSession(options: SearchSessionOptions): SearchSession {
  const debounceMs = options.debounceMs ?? 180;
  const [semanticHits, setSemanticHits] = createSignal<{
    key: string;
    hits: SemanticHit[];
  } | null>(null);
  const [semanticPending, setSemanticPending] = createSignal(false);
  const [semanticStatus, setSemanticStatus] = createSignal<SemanticStatus | undefined>(
    undefined,
  );

  // Check semantic status once on mount (if bridge available)
  if (options.semantic) {
    void options.semantic.status().then(setSemanticStatus).catch(() => {});
  }

  const parsed = createMemo(() => {
    const parseOpts =
      typeof options.parseOptions === "function"
        ? options.parseOptions()
        : options.parseOptions;
    return parseUnifiedQuery(options.query(), options.catalog, parseOpts);
  });

  // Compute eligible notes independently of sort/group/limit so changing sort
  // order does not re-trigger semantic retrieval!
  const eligible = createMemo(() => {
    options.today?.();
    const p = parsed();
    if (!p.valid || p.commandMode) return [];
    const all = options.notes();
    if (!p.hasStructuredFilter) return [...all];
    const now = Date.now();
    return all.filter((note) => p.match(note, undefined, now));
  });

  const semanticKey = createMemo(() => {
    const p = parsed();
    if (!p.valid || p.commandMode || p.text.trim().length < 3) return "";
    const ids = eligible()
      .map((n) => n.id)
      .sort()
      .join(",");
    const ver = options.semanticVersion ? options.semanticVersion() : semanticVersionSignal();
    return `${ver}\0${p.text.trim()}\0${ids}`;
  });

  let requestSeq = 0;

  createEffect(
    () => ({
      key: semanticKey(),
      text: parsed().text.trim(),
      eligibleIds: eligible().map((n) => n.id),
    }),
    ({ key, text, eligibleIds }) => {
      if (!key || !options.semantic || !eligibleIds.length) {
        setSemanticPending(false);
        if (!key) setSemanticHits(null);
        return;
      }

      // If we already have hits for this exact (version, phrase, eligibleIds), keep them!
      if (semanticHits()?.key === key) {
        setSemanticPending(false);
        return;
      }

      const seq = ++requestSeq;
      setSemanticPending(true);
      const timer = setTimeout(() => {
        void options.semantic!
          .search(text, { eligibleIds, limit: 50 })
          .then((hits) => {
            if (seq !== requestSeq) return;
            setSemanticHits({ key, hits });
            setSemanticPending(false);
          })
          .catch(() => {
            if (seq !== requestSeq) return;
            setSemanticPending(false);
          });
      }, debounceMs);

      return () => {
        clearTimeout(timer);
      };
    },
  );

  const pipeline = createMemo<QueryPipelineResult>(() => {
    options.today?.();
    const p = parsed();
    const key = semanticKey();
    const activeHits =
      key && semanticHits()?.key === key ? semanticHits()!.hits : undefined;
    const opened = options.opened ? options.opened() : lastOpenedSignal();
    return runQueryPipeline({
      notes: options.notes(),
      parsed: p,
      catalog: options.catalog,
      semanticHits: activeHits,
      opened,
    });
  });

  return {
    parsed,
    pipeline,
    semanticPending,
    semanticStatus,
  };
}
