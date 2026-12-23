import {
  browserUrl,
  findMatchingNotebook,
  identifiesPage,
  resolveOneNoteDeepLink,
  type OneNotePageCandidate,
  type ParsedOneNoteDeepLink,
} from "./openPage";
import type { OneNoteState } from "./types";

export type DeepLinkHost = {
  /** The synced pages a link can point at. */
  pages: () => readonly OneNotePageCandidate[];
  open: (noteId: string) => void;
  /** True while a sync or another library operation runs. */
  busy: () => boolean;
  /** Tells the user that the link opens after the running sync. */
  waiting: () => void;
  state: () => Promise<OneNoteState>;
  /** Downloads the sections the link can be in. */
  lookUp: (
    parsed: ParsedOneNoteDeepLink,
    isCurrent: () => boolean,
  ) => Promise<{ error?: string; outsideSelection?: boolean }>;
  /** Nox can't open the link; `url` shows its page in a browser. */
  failed: (reason: string, url: string | undefined) => void;
};

const AMBIGUOUS = "Multiple synced OneNote pages match this link.";

/**
 * Opens OneNote deep links. The newest link wins, and one that arrives while a
 * sync runs is kept until `resume` is called after it.
 */
export function createDeepLinkOpener(host: DeepLinkHost) {
  let seq = 0;
  /** The link being looked up, so a double click does not start over. */
  let running: string | undefined;
  /** The link to open once the running sync ends. */
  let pending: string | undefined;

  async function resolve(raw: string, isCurrent: () => boolean) {
    const initial = resolveOneNoteDeepLink(raw, host.pages());
    if (initial.status === "matched") return host.open(initial.id);
    if (initial.status === "invalid")
      return host.failed("Could not open this OneNote link.", undefined);
    const { parsed } = initial;
    const fail = (reason: string) => host.failed(reason, browserUrl(parsed));
    if (initial.status === "ambiguous") return fail(AMBIGUOUS);
    if (!identifiesPage(parsed))
      return fail("This link does not say which OneNote page it points to.");

    const state = await host.state().catch(() => undefined);
    if (!isCurrent()) return;
    if (!state?.signedInRead)
      return fail(
        "This OneNote page isn't synced yet. Sign in to OneNote in Settings to sync your notebooks.",
      );
    if (!state.selectedNotebookIds.length)
      return fail(
        "This OneNote page isn't synced yet. Select notebooks in OneNote Settings and sync.",
      );
    const configuredOrigin = URL.parse(state.config.sharePointOrigin)?.origin.toLowerCase();
    if (parsed.siteOrigin && configuredOrigin && configuredOrigin !== parsed.siteOrigin)
      return fail(
        "This link points to a different site than the SharePoint site configured in OneNote Settings.",
      );
    const notebook = findMatchingNotebook(parsed, state.notebooks);
    if (notebook && !state.selectedNotebookIds.includes(notebook.id))
      return fail(
        `Notebook “${notebook.name}” isn't selected for OneNote sync. Enable it in OneNote Settings and sync.`,
      );

    if (host.busy()) {
      pending = raw;
      return host.waiting();
    }
    const { error, outsideSelection } = await host.lookUp(parsed, isCurrent);
    if (!isCurrent()) return;
    const retried = resolveOneNoteDeepLink(raw, host.pages());
    if (retried.status === "matched") return host.open(retried.id);
    if (retried.status === "ambiguous") return fail(AMBIGUOUS);
    if (error) return fail(`Could not find this OneNote page (${error}).`);
    fail(
      outsideSelection
        ? "Could not find this OneNote page in your selected notebooks. Check your notebook selection in OneNote Settings."
        : "Could not find this OneNote page after syncing. Check that its notebook is selected in OneNote Settings.",
    );
  }

  async function open(raw: string) {
    if (raw === running) return;
    const current = ++seq;
    const isCurrent = () => current === seq;
    running = raw;
    pending = undefined;
    try {
      await resolve(raw, isCurrent);
    } finally {
      if (isCurrent()) running = undefined;
    }
  }

  return {
    open,
    /** Call when `busy` turns false: opens the link that was waiting for it. */
    resume() {
      const raw = pending;
      pending = undefined;
      if (raw) void open(raw);
    },
  };
}

export type DeepLinkOpener = ReturnType<typeof createDeepLinkOpener>;
