/** @jsxImportSource @solidjs/web */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  lazy,
  Loading,
  Show,
} from "solid-js";
import { NoteBanners } from "./NoteBanners";
import { isKind, type Note } from "@nox/core/notes";
import "./views.css";
import { useServices } from "@nox/core/extensions";

const MarkdownNote = lazy(() => import("./markdown/MarkdownNote"), {
  export: "MarkdownNote",
});

/** Maximum number of recently viewed Markdown editors to keep mounted. */
const maxPoolSize = 3;

/**
 * Small LRU pool of kept-alive Markdown notes: mounts editors on demand and
 * keeps the most recently used ones warm for fast switching.
 */
export function NoteView(props: { active: boolean }) {
  const { notes, spaces } = useServices();
  const [pool, setPool] = createSignal<string[]>([]);
  const lastUsed = new Map<string, number>();
  let useTick = 0;

  const isMarkdown = (note: Note | undefined) => !!note && isKind(note, "markdown");

  const activeMarkdownId = createMemo(() => {
    const note = spaces.activeNote();
    return note && isKind(note, "markdown") ? note.id : undefined;
  });

  // Mount the active Markdown note on demand and evict least-recently-used ones.
  createEffect(
    () => ({ active: props.active, id: activeMarkdownId() }),
    ({ active, id }) => {
      if (!active || !id) return;
      lastUsed.set(id, ++useTick);
      setPool((current) => {
        if (current.includes(id)) return current;
        const byId = notes.byId();
        const live = current.filter((item) => isMarkdown(byId.get(item)));
        live.push(id);
        while (live.length > maxPoolSize) {
          let victim = -1;
          let oldest = Infinity;
          for (let i = 0; i < live.length; i++) {
            const item = live[i]!;
            if (item === id) continue;
            const used = lastUsed.get(item) ?? 0;
            if (used < oldest) {
              oldest = used;
              victim = i;
            }
          }
          if (victim < 0) break;
          const [removed] = live.splice(victim, 1);
          if (removed) lastUsed.delete(removed);
        }
        return live;
      });
    },
  );

  // Drop deleted notes from the pool.
  createEffect(
    () => notes.byId(),
    (byId) => {
      setPool((current) => {
        const next = current.filter((id) => isMarkdown(byId.get(id)));
        return next.length === current.length ? current : next;
      });
    },
  );

  return (
    <div class="markdown-pool">
      <For each={pool()}>
        {(id) => {
          const note = () => notes.byId().get(id);
          const isActive = () => props.active && activeMarkdownId() === id;
          return (
            <div
              class="markdown-slot"
              data-active={isActive() ? "" : undefined}
              aria-hidden={isActive() ? undefined : "true"}
              inert={!isActive()}
            >
              <Show when={note()}>
                {(current) => (
                  <div class="note-view flex h-full min-h-0 flex-col">
                    <NoteBanners note={current()} />
                    <Loading fallback={null}>
                      <MarkdownNote id={id} active={isActive()} />
                    </Loading>
                  </div>
                )}
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}
