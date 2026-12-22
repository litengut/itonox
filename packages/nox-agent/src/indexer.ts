import { createEffect, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { indexingModelLabel } from "@nox/ai/models";
import { nox } from "@nox/core/bridge";
import { noteTitle, type Note } from "@nox/core/notes";
import { withProp } from "@nox/core/properties";
import { readPreference, writePreference } from "@nox/core/preferences";
import {
  cleanTitle,
  indexInput,
  isAIIndexExcluded,
  isUntitled,
  mergeAITags,
  needsIndex,
  parseAITags,
  withAIIndex,
} from "@nox/query/aiIndex";
import { readTags, withTags } from "@nox/query/tags";
import { readableError } from "@nox/ui/errors";
import { parseIndexLog } from "./savedPreferences";
import { loadModel } from "./ui/modelSettings";
import type { IndexLogEntry } from "./ui/types";

const autoIndexKey = "autoIndex";
const autoTagKey = "autoTag";
const indexLogKey = "indexLog";

export function loadIndexLog(): IndexLogEntry[] {
  return parseIndexLog(readPreference(indexLogKey));
}

export function loadFlag(key: string) {
  const value = readPreference(key);
  if (typeof value === "boolean") return value;
  return value !== "off";
}

export function saveFlag(key: string, value: boolean) {
  writePreference(key, value);
}

/** What the AI index needs from the app: a small, explicit surface instead of the store. */
export type IndexerHost = {
  /** The current notes, always up to date (not the signal). */
  latestNotes: () => Note[];
  /** The notes as a signal; changes start the background indexing. */
  notes: Accessor<Note[]>;
  ready: Accessor<boolean>;
  /** A sync or another library operation is running (reactive). */
  syncing: Accessor<boolean>;
  /** The library is locked for editing (the plain mirror of `syncing`). */
  locked: () => boolean;
  commit: (next: Note[]) => void;
  /** Writes a pending canvas edit into its note. */
  flushCanvas: () => void;
  setMessage: (message: string) => void;
};

/**
 * AI indexing: titles, descriptions and tags for notes, run by hand or in the
 * background, with a log of every run. Create it inside the store's owner (it
 * creates an effect).
 */
export function createIndexer(host: IndexerHost) {
  // Plain mirrors: signal writes apply after a flush; handlers read these.
  let indexingNow = false;
  let indexBackoff = 0;
  let indexLogNow = loadIndexLog();

  const [indexing, setIndexing] = createSignal(false);
  const [indexProgress, setIndexProgress] = createSignal<string | null>(null);
  const [autoIndex, setAutoIndexSignal] = createSignal(loadFlag(autoIndexKey));
  const [autoTag, setAutoTagSignal] = createSignal(loadFlag(autoTagKey));
  const [indexLog, setIndexLogSignal] = createSignal(indexLogNow);

  function logIndex(entry: Omit<IndexLogEntry, "id">) {
    indexLogNow = [{ id: crypto.randomUUID(), ...entry }, ...indexLogNow].slice(
      0,
      50,
    );
    setIndexLogSignal(indexLogNow);
    writePreference(indexLogKey, indexLogNow);
  }
  function clearIndexLog() {
    indexLogNow = [];
    setIndexLogSignal([]);
    writePreference(indexLogKey, undefined);
  }

  async function buildIndex(noteId?: string, auto = false) {
    if (indexingNow) return;
    host.flushCanvas();
    const candidates = host.latestNotes().filter((item) =>
      noteId
        ? item.id === noteId && !isAIIndexExcluded(item)
        : needsIndex(item),
    );
    const input = candidates
      .slice(0, auto ? 12 : 60)
      .map(indexInput)
      .filter((entry) => entry.body.trim() || noteId);
    if (!input.length) {
      if (!auto) host.setMessage("Every note is indexed and summarized.");
      return;
    }
    indexingNow = true;
    setIndexing(true);
    setIndexProgress(
      `Indexing ${input.length} note${input.length === 1 ? "" : "s"}…`,
    );
    const vocabulary = parseAITags(host.latestNotes().flatMap(readTags));
    const started = Date.now();
    const chosen = loadModel();
    const modelLabel = indexingModelLabel(chosen);
    const logged: IndexLogEntry["notes"] = [];
    try {
      const generated = await nox.index(input, vocabulary, chosen);
      let tagged = 0;
      host.commit(
        host.latestNotes().map((item) => {
          const original = input.find((entry) => entry.id === item.id);
          const result = generated.find((entry) => entry.id === item.id);
          if (!original) return item;
          if (
            !result ||
            original.fingerprint !== indexInput(item).fingerprint
          ) {
            logged.push({
              id: item.id,
              title: noteTitle(item),
              added: [],
              skipped: true,
            });
            return item;
          }
          const suggested = result.tags ?? [];
          const current = readTags(item);
          const tags =
            autoTag() || noteId ? mergeAITags(item, suggested) : current;
          if (tags.length > current.length) tagged++;
          const suggestedTitle = cleanTitle(result.title ?? "");
          const title =
            suggestedTitle && isUntitled(noteTitle(item))
              ? suggestedTitle
              : noteTitle(item);
          const renamed = withProp(item, "title", title);
          logged.push({
            id: item.id,
            title: noteTitle(item),
            description: result.description.trim(),
            added: tags.filter((tag) => !current.includes(tag)),
          });
          // Title is hashed into the fingerprint; index the renamed note so it isn't re-indexed.
          return withAIIndex(withTags(renamed, tags), result, suggested);
        }),
      );
      indexBackoff = 0;
      logIndex({
        at: started,
        auto,
        model: modelLabel,
        durationMs: Date.now() - started,
        notes: logged,
      });
      if (!auto)
        host.setMessage(
          `Indexed ${generated.length} note${
            generated.length === 1 ? "" : "s"
          }${tagged ? ` and tagged ${tagged}` : ""}.`,
        );
    } catch (error) {
      indexBackoff = Date.now() + 5 * 60 * 1000;
      logIndex({
        at: started,
        auto,
        model: modelLabel,
        durationMs: Date.now() - started,
        error: readableError(error),
        notes: input.map(({ id, title }) => ({ id, title, added: [] })),
      });
      host.setMessage(
        `${
          auto ? "Automatic AI indexing paused for 5 minutes. " : ""
        }${readableError(error)}`,
      );
    } finally {
      indexingNow = false;
      setIndexing(false);
      setIndexProgress(null);
    }
  }

  const setAutoIndex = (on: boolean) => {
    saveFlag(autoIndexKey, on);
    setAutoIndexSignal(on);
  };
  const setAutoTag = (on: boolean) => {
    saveFlag(autoTagKey, on);
    setAutoTagSignal(on);
  };

  // Index changed notes in the background once editing settles.
  createEffect(
    () => ({
      ready: host.ready(),
      auto: autoIndex(),
      busy: host.syncing(),
      list: host.notes(),
      indexing: indexing(),
    }),
    ({ ready: isReady, auto, busy, list }) => {
      if (!isReady || !auto || busy) return;
      if (!list.some(needsIndex)) return;
      const wait = Math.max(12000, indexBackoff - Date.now());
      const timer = setTimeout(() => {
        if (!host.locked()) void buildIndex(undefined, true);
      }, wait);
      return () => clearTimeout(timer);
    },
  );

  return {
    indexing,
    indexProgress,
    buildIndex,
    autoIndex,
    setAutoIndex,
    autoTag,
    setAutoTag,
    indexLog,
    logIndex,
    clearIndexLog,
    /** True while an index run is in progress, always up to date. */
    busy: () => indexingNow,
  };
}

export type Indexer = ReturnType<typeof createIndexer>;
