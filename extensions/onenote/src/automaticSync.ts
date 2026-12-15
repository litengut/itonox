import { preferences } from "./syncPreferences";
import { createEffect, onCleanup } from "solid-js";
import type { OneNoteServices } from "./actions";
import { oneNoteApi } from "./client";
import { unsyncedChangeCount } from "./sync";
import { appendSyncLog, errorMessage, pushSavedNotes, runFullOneNoteSync } from "./syncActions";
import { footerBusyLabel, setFooterBusyLabel, syncContext } from "./ui/OneNoteUI";

export function startAutomaticSync(services: OneNoteServices) {
  let disposed = false;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Set<string>();
  const canPush = () => preferences().pushOnSave && !preferences().pullOnly;
  const available = () => services.library.ready() && !services.library.busy();
  function debounce() {
    clearTimeout(timer);
    timer = setTimeout(() => void run("save"), 4000);
  }

  async function run(reason: "startup" | "interval" | "save") {
    if (disposed) return;
    if (!available() || footerBusyLabel()) {
      if (reason === "save" && canPush()) debounce();
      return;
    }
    const ids = new Set(pending);
    if (reason === "save") pending.clear();
    const notify = (message: string) => {
      if (!disposed && preferences().notify) services.ui.message(message);
    };
    setFooterBusyLabel("Checking OneNote…");
    try {
      if (!(await services.notes.saved())) throw new Error("Local save failed. OneNote sync paused.");
      const state = await oneNoteApi.invoke("state");
      if (disposed || !available() || !state.signedInRead || !state.selectedNotebookIds.length) return;
      const ctx = syncContext(services);
      ctx.onStatusMessage = notify;
      if (reason === "save") {
        if (canPush()) await pushSavedNotes(ctx, state, ids, setFooterBusyLabel);
        return;
      }
      if (reason === "interval" ? !preferences().minutes : !preferences().startup) return;
      const res = await runFullOneNoteSync(ctx, setFooterBusyLabel, {
        pullOnly: preferences().pullOnly || !state.signedInWrite,
      });
      if (res.firstError) notify(res.firstError);
    } catch (error) {
      const message = errorMessage(error);
      appendSyncLog("error", message);
      notify(message);
    } finally {
      setFooterBusyLabel(null);
    }
  }

  createEffect(
    () => services.library.ready(),
    ready => {
      if (!ready || started) return;
      started = true;
      if (preferences().startup) void run("startup");
    },
  );
  createEffect(
    () => preferences().minutes,
    minutes => {
      if (!minutes) return;
      const interval = setInterval(() => void run("interval"), minutes * 60_000);
      return () => clearInterval(interval);
    },
  );
  createEffect(canPush, enabled => {
    if (!enabled) {
      clearTimeout(timer);
      pending.clear();
    }
  });
  onCleanup(() => {
    disposed = true;
    clearTimeout(timer);
  });
  return ({ ids }: { ids: string[] }) => {
    if (!canPush()) return;
    const notes = services.notes.byId();
    for (const id of ids) {
      const note = notes.get(id);
      if (note && unsyncedChangeCount(note)) pending.add(id);
      else pending.delete(id);
    }
    if (pending.size) debounce();
  };
}
