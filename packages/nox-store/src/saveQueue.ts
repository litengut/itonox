import type { Note } from "@nox/core/notes";

export type SaveStatus = "Saving…" | "Saved locally" | "Save failed";

/** Milliseconds before each retry of a failed save; the last delay repeats. */
const retryDelays = [2000, 5000, 15000, 30000];

export type SaveQueueOptions = {
  saveChanges: (changes: { upserts: Note[]; removed: string[] }) => Promise<unknown>;
  /** The current version of a note, or undefined once it is gone. */
  latest: (id: string) => Note | undefined;
  /** Runs before each write, e.g. to save the property config the notes depend on. */
  prepare?: () => Promise<void>;
  onStatus: (status: SaveStatus) => void;
  /** Called with the ids a successful write covered. */
  onSaved: (ids: string[]) => void;
  onError: (error: unknown) => void;
  delays?: number[];
};

/**
 * Writes note changes in order and remembers every id whose write failed, so
 * a later save, a retry timer or a flush writes it again.
 */
export function createSaveQueue(options: SaveQueueOptions) {
  const delays = options.delays ?? retryDelays;
  /** Ids not yet written, with a stamp that changes on every edit. */
  const outstanding = new Map<string, number>();
  let stamp = 0;
  let chain: Promise<void> = Promise.resolve();
  let queued = 0;
  let failures = 0;
  let lastError: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function cancelRetry() {
    clearTimeout(timer);
    timer = undefined;
  }

  function scheduleRetry() {
    cancelRetry();
    if (disposed || outstanding.size === 0) return;
    const delay = delays[Math.min(failures - 1, delays.length - 1)] ?? 30000;
    timer = setTimeout(() => {
      timer = undefined;
      void enqueue();
    }, delay);
  }

  /** Always the latest version; a note gone from memory is a removal. */
  function changesFor(ids: Iterable<string>) {
    const upserts: Note[] = [];
    const removed: string[] = [];
    for (const id of ids) {
      const note = options.latest(id);
      if (note) upserts.push(note);
      else removed.push(id);
    }
    return { upserts, removed };
  }

  async function write(ids: string[]) {
    const stamps = ids.map((id) => outstanding.get(id));
    await options.saveChanges(changesFor(ids));
    // An id edited during the write stays outstanding.
    ids.forEach((id, index) => {
      if (outstanding.get(id) === stamps[index]) outstanding.delete(id);
    });
    options.onSaved(ids);
  }

  async function attempt() {
    const ids = [...outstanding.keys()];
    if (ids.length > 0) {
      try {
        await options.prepare?.();
        try {
          await write(ids);
        } catch (error) {
          if (ids.length === 1) throw error;
          // One note that can't be written must not hold back the others.
          let failed = undefined as { error: unknown } | undefined;
          const writeEach = async (due: (id: string) => boolean) => {
            for (const id of ids) {
              if (!outstanding.has(id) || !due(id)) continue;
              try {
                await write([id]);
              } catch (reason) {
                failed ??= { error: reason };
              }
            }
          };
          await writeEach((id) => options.latest(id) !== undefined);
          // A removed note's content may have moved into one that is not
          // written yet (a resolved conflict), so removals wait for those.
          await writeEach(
            (id) =>
              options.latest(id) === undefined &&
              ![...outstanding.keys()].some((other) => options.latest(other)),
          );
          if (failed) throw failed.error;
        }
        failures = 0;
      } catch (error) {
        failures += 1;
        lastError = error;
        options.onError(error);
        scheduleRetry();
      }
    }
    queued -= 1;
    if (queued === 0)
      options.onStatus(outstanding.size === 0 ? "Saved locally" : "Save failed");
  }

  function enqueue() {
    queued += 1;
    options.onStatus("Saving…");
    chain = chain.then(attempt);
    return chain;
  }

  return {
    /** Records edited and removed note ids and starts a write that includes every outstanding id. */
    change(ids: Iterable<string>) {
      for (const id of ids) outstanding.set(id, ++stamp);
      cancelRetry();
      void enqueue();
    },
    /** Writes everything outstanding now; throws if that still fails. */
    async flush() {
      cancelRetry();
      await enqueue();
      if (outstanding.size > 0)
        throw lastError ?? new Error("Could not save notes.");
    },
    /**
     * Sends everything outstanding at once, without waiting for running
     * writes: for a closing window, where nothing can be awaited. The main
     * process still writes in the order it receives them.
     */
    sendNow() {
      if (outstanding.size > 0)
        void options.saveChanges(changesFor(outstanding.keys())).catch(() => {});
    },
    /** Waits for running writes; false while something is not saved. */
    async settled() {
      await chain;
      return outstanding.size === 0;
    },
    /** Forgets outstanding ids, after the notes were replaced from disk. */
    reset() {
      outstanding.clear();
      failures = 0;
      cancelRetry();
    },
    dispose() {
      disposed = true;
      cancelRetry();
    },
  };
}
