import host from "./host.js?raw";
import type { Built } from "@itonox/interactive/renderer/build";
import { isKind, noteTitle, type Note } from "@itonox/core/notes";
import { publishing } from "../client";

export async function website(
  note: Note,
  built: Built,
  assets: string[],
  notes: Note[],
  appearance: string,
  site: string,
) {
  if (!isKind(note, "interactive")) throw Error("Select an interactive note");
  const {
    default: { js, css },
  } = await import("virtual:portable-note");
  const files = await publishing.invoke("assets", note.id, assets);
  const self = {
    id: note.id,
    properties: { kind: "interactive", title: noteTitle(note) },
    meta: {},
    source: "",
    assets,
    websiteAssets: files,
  };
  const runtime = `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"><style>${css} html,body,#root{height:100%;margin:0;color:var(--surface-fg);background:var(--surface-bg);font-family:var(--font-sans)}#root{overflow:auto}</style><div id=root></div><script>${js.replace(
    /<\/script/gi,
    "<\\/script",
  )}</script>`;
  const render = {
    type: "render",
    noteId: note.id,
    code: built.code,
    css: built.css,
    components: built.components,
    snapshot: {
      notes: [self, ...notes],
      definitions: [],
      tags: [],
      appearance,
    },
  };
  const payload = JSON.stringify({ site, render, runtime }).replaceAll(
    "<",
    "\\u003c",
  );
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${noteTitle(
    note,
  )
    .replaceAll("&", "&amp;")
    .replaceAll(
      "<",
      "&lt;",
    )}</title><style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}output:not(:empty){position:fixed;bottom:0;background:#fff;color:#932;padding:12px}</style><iframe title="Interactive note" sandbox="allow-scripts"></iframe><output></output><script id=payload type=application/json>${payload}</script><script>${host}</script>`;
}
