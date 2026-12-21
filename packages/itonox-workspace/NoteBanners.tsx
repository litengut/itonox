/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
import { For } from "solid-js";
import { points } from "@itonox/core/extensions";
import type { Note } from "@itonox/core/notes";
import { ConflictBanner } from "./ConflictBanner";

type BannerNote = Note;

/** The banners extensions registered above a note (each renders nothing when it doesn't apply). */
export function NoteBanners(props: { note: BannerNote }) {
  return (
    <>
      <ConflictBanner note={props.note} />
      <For each={points.noteBanners.items()}>
      {(banner) => <Dynamic component={banner} note={props.note} />}
      </For>
    </>
  );
}

/** The panels extensions registered below a note (Backlinks…). */
export function NoteFooters(props: { note: BannerNote }) {
  return (
    <For each={points.noteFooters.items()}>
      {(footer) => <Dynamic component={footer} note={props.note} />}
    </For>
  );
}
