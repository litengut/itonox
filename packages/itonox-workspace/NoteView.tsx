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
import { noteIdFromTab } from "@itonox/core/spaces";
import { useApp } from "@itonox/core/context";
import { isKind, type Note } from "@itonox/core/notes";
import "./views.css";

const MarkdownNote = lazy(() => import("./markdown/MarkdownNote"), {
  export: "MarkdownNote",
});

/**
 * Pool of kept-alive Markdown notes: every space's active Markdown note stays
 * mounted at all times so switching spaces never remounts the editor.
 */
export function NoteView(props: { active: boolean }) {
  const app = useApp();
  const [pool, setPool] = createSignal<string[]>([]);

  const isMarkdown = (note: Note | undefined) => !!note && isKind(note, "markdown");

  const activeMarkdownId = createMemo(() => {
    const note = app.activeNote();
    return note && isKind(note, "markdown") ? note.id : undefined;
  });

  // Mount every space's active Markdown note immediately and keep them alive.
  createEffect(
    () => ({
      ready: app.ready(),
      spaces: app.spaces(),
      byId: app.notesById(),
      activeId: activeMarkdownId(),
    }),
    ({ ready, spaces, byId, activeId }) => {
      if (!ready) return;
      const needed: string[] = [];
      for (const space of spaces) {
        const id = noteIdFromTab(space.active);
        if (id && isMarkdown(byId.get(id)) && !needed.includes(id)) needed.push(id);
      }
      if (activeId && !needed.includes(activeId)) needed.push(activeId);
      setPool((current) => {
        const live = current.filter(
          (id) => isMarkdown(byId.get(id)) && needed.includes(id),
        );
        const missing = needed.filter((id) => !live.includes(id));
        if (!missing.length && live.length === current.length) return current;
        return [...live, ...missing];
      });
    },
  );

  return (
    <div class="markdown-pool">
      <For each={pool()}>
        {(id) => {
          const note = () => app.notesById().get(id);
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
                  <div class="note-view">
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
