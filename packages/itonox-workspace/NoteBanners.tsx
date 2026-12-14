/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
import { For } from "solid-js";
import { noteBanners, type NoteBanner } from "@itonox/core/extensions";

import { ConflictBanner } from "./ConflictBanner";

type BannerNote = Parameters<NoteBanner>[0]["note"];

/** The banners extensions registered above a note (each renders nothing when it doesn't apply). */
export function NoteBanners(props: { note: BannerNote }) {
  return (
    <>
      <ConflictBanner note={props.note} />
      <For each={noteBanners()}>
      {(banner) => <Dynamic component={banner} note={props.note} />}
      </For>
    </>
  );
}
