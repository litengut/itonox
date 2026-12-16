import { hasBridge, itonox } from "@itonox/core/bridge";
import { defineCommand } from "@itonox/core/commands";
import { defineExtension, points } from "@itonox/core/extensions";
import type { PropertyContribution } from "@itonox/core/properties";
import { readableError } from "@itonox/ui/errors";
import { Download, RefreshCw } from "lucide";
import { bumpSemanticVersion, syncSemanticIndex } from "./semanticIndex";
import { lastOpenedSignal } from "./timeTags";

/** When a note was last opened on this device. */
export const openedProperty: PropertyContribution = {
  property: {
    id: "opened",
    key: "opened",
    name: "Last opened",
    type: { id: "datetime" },
    icon: "Calendar",
    hideWhenEmpty: true,
  },
  read: (note) => lastOpenedSignal()[note.id],
};

/**
 * The query language and saved-query folders. Other packages contribute to
 * `queryPoints` (custom queries, default folders, tree decorators, words, operators); the
 * words for the built-in property types live in the matcher for now. It also
 * owns the last-opened map, so it contributes the `opened` property, and wires
 * local semantic model download + incremental indexing.
 */
export const queryExtension = defineExtension({
  id: "query",
  name: "Queries",
  locked: true,
  activate(ext) {
    ext.contribute(points.properties, openedProperty);

    if (!hasBridge() || !itonox.semantic) return;
    const semantic = itonox.semantic;
    let activeController: AbortController | undefined;
    let inFlight: Promise<void> | undefined;
    let pending: { forceMessage: boolean } | undefined;
    let disposed = false;

    async function executeIndex(forceMessage: boolean) {
      if (disposed || !ext.services.library.ready()) return;
      const controller = new AbortController();
      activeController = controller;
      try {
        const status = await semantic.status();
        if (!status.ready) {
          if (forceMessage) {
            ext.services.ui.message(
              status.error ?? "Semantic search model isn't downloaded yet.",
            );
          }
          return;
        }
        const notes = ext.services.notes.all();
        const result = await syncSemanticIndex(notes, semantic, {
          signal: controller.signal,
        });
        if (forceMessage && !controller.signal.aborted) {
          ext.services.ui.message(
            result.total
              ? `Indexed ${result.done} chunks for semantic search.`
              : "Semantic search index is up to date.",
          );
        }
      } catch (error) {
        if (!controller.signal.aborted && forceMessage) {
          ext.services.ui.message(readableError(error));
        }
      } finally {
        if (activeController === controller) activeController = undefined;
      }
    }

    /** Serialize and coalesce syncs so older embed calls can never race with newer plans. */
    function runIndex(forceMessage = false): Promise<void> {
      if (disposed || !ext.services.library.ready()) return Promise.resolve();
      if (inFlight) {
        pending = { forceMessage: (pending?.forceMessage ?? false) || forceMessage };
        return inFlight;
      }
      const drain = (async () => {
        let nextForce = forceMessage;
        while (!disposed) {
          await executeIndex(nextForce);
          if (!pending) break;
          nextForce = pending.forceMessage;
          pending = undefined;
        }
      })().finally(() => {
        inFlight = undefined;
      });
      inFlight = drain;
      return drain;
    }

    ext.contribute(
      points.commands,
      defineCommand({
        id: "query.downloadSemanticModel",
        category: "Settings and sync",
        title: "Download semantic search model",
        icon: Download,
        run: async () => {
          ext.services.ui.message("Downloading semantic search model…");
          const unsub = semantic.onPullProgress((progress) => {
            const pct = progress.total
              ? ` (${Math.round((progress.done / progress.total) * 100)}%)`
              : "";
            ext.services.ui.message(`Downloading ${progress.label}${pct}…`);
          });
          try {
            await semantic.pull();
            ext.services.ui.message("Semantic search model ready. Indexing notes…");
            await runIndex(true);
          } catch (error) {
            ext.services.ui.message(readableError(error));
          } finally {
            unsub();
          }
        },
      }),
    );

    ext.contribute(
      points.commands,
      defineCommand({
        id: "query.reindexSemantic",
        category: "Settings and sync",
        title: "Rebuild semantic search index",
        icon: RefreshCw,
        run: async () => {
          try {
            await semantic.clear();
            bumpSemanticVersion();
            await runIndex(true);
          } catch (error) {
            ext.services.ui.message(readableError(error));
          }
        },
      }),
    );

    // Keep the local semantic index synchronized once the library has loaded and on saves.
    ext.on("library.loaded", () => {
      void runIndex(false);
    });
    ext.on("notes.saved", () => {
      void runIndex(false);
    });
    if (ext.services.library.ready()) {
      void runIndex(false);
    }
    return () => {
      disposed = true;
      pending = undefined;
      activeController?.abort();
    };
  },
});
