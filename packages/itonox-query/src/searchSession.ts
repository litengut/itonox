import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { Note } from "@itonox/core/notes";
import type { PropertyCatalog } from "@itonox/core/properties";
import { runQueryPipeline, type QueryPipelineResult } from "./pipeline";
import type { SemanticBridge, SemanticHit } from "./semantic";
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
  /** Parser options (e.g. `allowCommandPrefix: true` for Cmd+K, `legacy: true` for v1 saved queries). */
  parseOptions?: ParseUnifiedOptions | Accessor<ParseUnifiedOptions>;
  /** Debounce delay in ms before triggering semantic retrieval (default 180). */
  debounceMs?: number;
};

export type SearchSession = {
  parsed: Accessor<QueryPipelineResult["parsed"]>;
  pipeline: Accessor<QueryPipelineResult>;
  semanticPending: Accessor<boolean>;
};

/**
 * Shared reactive search session consumed by the Sidebar draft, open ordinary
 * saved queries, and Cmd+K.
 *
 * - Evaluates structured filters once per update and passes the same eligible
 *   notes to both semantic retrieval and `runQueryPipeline`.
 * - Keys semantic retrieval strictly by `(semanticVersion, phrase, eligibleIds)`
 *   so changing `sort:`, `group:`, or `limit:` never restarts an in-flight
 *   semantic request or discards cached hits.
 * - Skips semantic retrieval completely for filter-only or empty queries.
 */
export function createSearchSession(options: SearchSessionOptions): SearchSession {
  const debounceMs = options.debounceMs ?? 180;
  const [semanticHits, setSemanticHits] = createSignal<{
    key: string;
    hits: SemanticHit[];
  } | null>(null);
  const [semanticPending, setSemanticPending] = createSignal(false);

  const parsed = createMemo(() => {
    const parseOpts =
      typeof options.parseOptions === "function"
        ? options.parseOptions()
        : options.parseOptions;
    return parseUnifiedQuery(options.query(), options.catalog, parseOpts);
  });

  const eligible = createMemo(() => {
    options.today?.();
    const p = parsed();
    if (!p.valid || p.commandMode) return [];
    const all = options.notes();
    if (!p.hasStructuredFilter) return [...all];
    const now = Date.now();
    return all.filter((note) => p.match(note, undefined, now));
  });

  // Key strictly by the actual semantic request so sort/group/limit edits never
  // re-trigger the effect or cancel a pending search.
  const semanticRequest = createMemo<{
    key: string;
    text: string;
    eligibleIds: string[];
  } | null>((prev) => {
    const p = parsed();
    const text = p.text.trim();
    if (!p.valid || p.commandMode || text.length < 3) return null;
    const eligibleIds = eligible()
      .map((n) => n.id)
      .sort();
    if (!eligibleIds.length) return null;
    const ver = options.semanticVersion
      ? options.semanticVersion()
      : semanticVersionSignal();
    const key = `${ver}\0${text}\0${eligibleIds.join(",")}`;
    return prev?.key === key ? prev : { key, text, eligibleIds };
  });

  let requestSeq = 0;

  createEffect(semanticRequest, (req) => {
    if (!req || !options.semantic) {
      requestSeq++;
      setSemanticPending(false);
      if (!req) setSemanticHits(null);
      return;
    }

    if (semanticHits()?.key === req.key) {
      setSemanticPending(false);
      return;
    }

    const seq = ++requestSeq;
    setSemanticPending(true);
    const timer = setTimeout(() => {
      void options.semantic!
        .search(req.text, { eligibleIds: req.eligibleIds, limit: 50 })
        .then((hits) => {
          if (seq !== requestSeq) return;
          setSemanticHits({ key: req.key, hits });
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
  });

  const pipeline = createMemo<QueryPipelineResult>(() => {
    options.today?.();
    const p = parsed();
    const req = semanticRequest();
    const activeHits =
      req && semanticHits()?.key === req.key ? semanticHits()!.hits : undefined;
    const opened = options.opened ? options.opened() : lastOpenedSignal();
    return runQueryPipeline({
      notes: options.notes(),
      parsed: p,
      catalog: options.catalog,
      eligible: eligible(),
      semanticHits: activeHits,
      opened,
    });
  });

  return {
    parsed,
    pipeline,
    semanticPending,
  };
}
