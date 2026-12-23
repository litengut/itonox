import { describe, expect, it, vi } from "vitest";
import { createDeepLinkOpener, type DeepLinkHost } from "../src/deepLink";
import type { OneNoteLink } from "../src/link";
import type { OneNotePageCandidate } from "../src/openPage";
import type { OneNoteState } from "../src/types";

const SITE = "https://contoso.sharepoint.com";
const link = (section: string) =>
  `nox://onenote/open?${new URLSearchParams({
    url: `${SITE}/sites/Team/Docs/School/${section}.one`,
  })}`;

function page(section: string): OneNotePageCandidate {
  return {
    id: section,
    title: `${section} page`,
    link: {
      siteUrl: `${SITE}/sites/Team`,
      notebookId: "/sites/Team/Docs/School",
      notebookName: "School",
      sectionPath: `/sites/Team/Docs/School/${section}.one`,
      sectionName: section,
      groupPath: [],
      pageId: section,
      revision: "",
      baselineText: {},
    } satisfies OneNoteLink,
  };
}

function setup(state: Partial<OneNoteState> = {}) {
  const pages: OneNotePageCandidate[] = [];
  const status = { busy: false };
  const host = {
    pages: () => pages,
    open: vi.fn<DeepLinkHost["open"]>(),
    busy: () => status.busy,
    waiting: vi.fn<DeepLinkHost["waiting"]>(),
    state: async () => ({
      config: { clientId: "c", tenant: "t", sharePointOrigin: SITE },
      signedInRead: true,
      signedInWrite: false,
      notebooks: [],
      selectedNotebookIds: ["/sites/Team/Docs/School"],
      ...state,
    }),
    lookUp: vi.fn<DeepLinkHost["lookUp"]>(async () => ({})),
    failed: vi.fn<DeepLinkHost["failed"]>(),
  };
  return { host, pages, status, opener: createDeepLinkOpener(host) };
}

describe("createDeepLinkOpener", () => {
  it("opens a synced page without a lookup", async () => {
    const { host, pages, opener } = setup();
    pages.push(page("Math"));
    await opener.open(link("Math"));
    expect(host.open).toHaveBeenCalledExactlyOnceWith("Math");
    expect(host.lookUp).not.toHaveBeenCalled();
  });

  it("opens the page after a double click during the lookup", async () => {
    const { host, pages, status, opener } = setup();
    let finish = () => {};
    host.lookUp.mockImplementation(async () => {
      status.busy = true;
      await new Promise<void>((resolve) => (finish = resolve));
      pages.push(page("Math"));
      status.busy = false;
      return {};
    });
    const first = opener.open(link("Math"));
    await vi.waitFor(() => expect(status.busy).toBe(true));
    await opener.open(link("Math"));
    finish();
    await first;
    expect(host.lookUp).toHaveBeenCalledTimes(1);
    expect(host.open).toHaveBeenCalledExactlyOnceWith("Math");
  });

  it("keeps the newest link that arrives during a sync and opens it afterwards", async () => {
    const { host, pages, status, opener } = setup();
    status.busy = true;
    await opener.open(link("Art"));
    await opener.open(link("Math"));
    expect(host.waiting).toHaveBeenCalledTimes(2);
    expect(host.lookUp).not.toHaveBeenCalled();
    pages.push(page("Art"), page("Math"));
    status.busy = false;
    opener.resume();
    opener.resume();
    await vi.waitFor(() => expect(host.open).toHaveBeenCalled());
    expect(host.open).toHaveBeenCalledExactlyOnceWith("Math");
    expect(host.failed).not.toHaveBeenCalled();
  });

  it("hands over the web address when Nox cannot open the page", async () => {
    const web = `${SITE}/sites/Team/Docs/School/Math.one?web=1`;
    for (const state of [{ signedInRead: false }, { selectedNotebookIds: [] }, {}]) {
      const { host, opener } = setup(state);
      await opener.open(link("Math"));
      expect(host.failed).toHaveBeenCalledExactlyOnceWith(expect.any(String), web);
      expect(host.open).not.toHaveBeenCalled();
    }
  });

  it("does not sync every notebook for a link that names no page", async () => {
    const { host, opener } = setup();
    const share = `${SITE}/:o:/s/Math/Eabc123?e=xyz`;
    await opener.open(`nox://onenote/open?${new URLSearchParams({ url: share })}`);
    expect(host.lookUp).not.toHaveBeenCalled();
    expect(host.failed).toHaveBeenCalledExactlyOnceWith(expect.any(String), share);
  });
});
