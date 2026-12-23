import { describe, expect, it } from "vitest";
import {
  browserUrl,
  findMatchingNotebook,
  findOneNoteDeepLink,
  identifiesPage,
  isOneNoteDeepLink,
  MAX_DEEP_LINK_LENGTH,
  parseOneNoteDeepLink,
  resolveOneNoteDeepLink,
  resolvePage,
  selectMatchingSections,
  type OneNotePageCandidate,
} from "../src/openPage";
import type { OneNoteLink } from "../src/link";
import type { OneNoteNotebook, SyncSectionMeta } from "../src/types";

const GUID_A = "12345678-9abc-4def-b012-3456789abcde";
const GUID_B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const GUID_C = "11111111-2222-4333-8444-555555555555";
const SEC_GUID = "99999999-8888-4777-8666-555555555555";

function makeLink(overrides: Partial<OneNoteLink>): OneNoteLink {
  return {
    siteUrl: "https://contoso.sharepoint.com/sites/Team",
    notebookId: "/sites/Team/Shared Documents/School",
    notebookName: "School",
    sectionPath: "/sites/Team/Shared Documents/School/Art.one",
    sectionName: "Art",
    groupPath: [],
    pageId: `{{${GUID_A}},1}`,
    revision: "rev-1",
    baselineText: {},
    ...overrides,
  };
}

function noxOpen(params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  return `nox://onenote/open?${qs}`;
}

describe("parseOneNoteDeepLink & URL validation", () => {
  it("accepts nox://onenote/open with explicit params and SharePoint .one URL fragment", () => {
    const spUrl =
      "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Art%20Class.one" +
      `#%C3%84%20%26%20B&section-id={${SEC_GUID}}&page-id={${GUID_A.toUpperCase()}}&end`;
    const parsed = parseOneNoteDeepLink(noxOpen({ url: spUrl }));
    expect(parsed).toMatchObject({
      scheme: "nox",
      siteOrigin: "https://contoso.sharepoint.com",
      sectionPath: "/sites/Team/Shared Documents/School/Art Class.one",
      section: "Art Class",
      pageId: GUID_A,
      title: "Ä & B",
    });
  });

  it("extracts signals from Doc.aspx wd=target(...) including nested section groups", () => {
    const docUrl =
      "https://contoso.sharepoint.com/sites/Team/_layouts/15/Doc.aspx" +
      `?sourcedoc={${SEC_GUID}}&action=edit&wd=target(Term%201/Math%20101.one|${SEC_GUID}/Lecture%201|${GUID_B}/)`;
    const parsed = parseOneNoteDeepLink(noxOpen({ url: docUrl }));
    expect(parsed).toMatchObject({
      scheme: "nox",
      siteOrigin: "https://contoso.sharepoint.com",
      section: "Math 101",
      groupPath: ["Term 1"],
      title: "Lecture 1",
      pageId: GUID_B,
    });
  });

  it("extracts signals from webUrl fallback when url lacks page-id", () => {
    const clientUrl =
      "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one";
    const webUrl =
      "https://contoso.sharepoint.com/sites/Team/_layouts/15/Doc.aspx" +
      `?sourcedoc={${SEC_GUID}}&wd=target(Math.one|${SEC_GUID}/Algebra|${GUID_B}/)`;
    const parsed = parseOneNoteDeepLink(noxOpen({ url: clientUrl, webUrl }));
    expect(parsed).toMatchObject({
      siteOrigin: "https://contoso.sharepoint.com",
      sectionPath: "/sites/Team/Shared Documents/School/Math.one",
      section: "Math",
      title: "Algebra",
      pageId: GUID_B,
    });
  });

  it("extracts compact 32-hex Graph page IDs", () => {
    const compact = GUID_A.replaceAll("-", "");
    const parsed = parseOneNoteDeepLink(
      noxOpen({ pageId: `0-${compact}!1-00000000000000000000000000000000` }),
    );
    expect(parsed?.pageId).toBe(GUID_A);
  });

  it("accepts legacy nox-onenote://open URLs", () => {
    const parsed = parseOneNoteDeepLink(`nox-onenote://open?pageId=${GUID_A}&title=Hello`);
    expect(parsed).toMatchObject({
      scheme: "nox-onenote",
      pageId: GUID_A,
      title: "Hello",
    });
    expect(parseOneNoteDeepLink(`nox-onenote://open/?title=Hello`)?.title).toBe("Hello");
  });

  it("rejects malformed, oversized, internal, credentialed, ported, and backslash URLs", () => {
    const base = "nox://onenote/open?title=";
    expect(isOneNoteDeepLink(base + "a".repeat(MAX_DEEP_LINK_LENGTH - base.length))).toBe(true);
    expect(isOneNoteDeepLink(base + "a".repeat(MAX_DEEP_LINK_LENGTH - base.length + 1))).toBe(false);

    const rejected = [
      "",
      "nox://onenote/open",
      "nox://onenote/open?",
      "nox://onenote/open?section=Math",
      "nox://onenote/open?title=%20%20",
      "nox://onenote/open/?title=Foo",
      "nox://onenote/delete?title=Foo",
      "nox://onenote?title=Foo",
      "nox://app/index.html?title=Foo",
      "nox://assets/abc.png?title=Foo",
      "nox://node/123/assets/a.png?title=Foo",
      "nox://preview/token/?title=Foo",
      "nox://user@onenote/open?title=Foo",
      "nox://user:pass@onenote/open?title=Foo",
      "nox://:pass@onenote/open?title=Foo",
      "nox://onenote:8080/open?title=Foo",
      "nox-onenote://open:443?title=Foo",
      "nox-onenote://user@open?title=Foo",
      "nox-onenote://delete?title=Foo",
      "nox://onenote\\open?title=Foo",
      "nox://onenote/open?title=Foo\\Bar",
      "https://onenote/open?title=Foo",
      noxOpen({ url: "http://contoso.sharepoint.com/sites/Team/Math.one" }),
      noxOpen({ url: "javascript:alert(1)" }),
      noxOpen({ url: "file:///etc/passwd" }),
      noxOpen({ url: "https://user:pass@contoso.sharepoint.com/sites/Team/Math.one" }),
      noxOpen({ title: "Ok", webUrl: "http://contoso.sharepoint.com/Doc.aspx" }),
    ];
    for (const candidate of rejected) {
      expect(isOneNoteDeepLink(candidate), candidate).toBe(false);
      expect(parseOneNoteDeepLink(candidate), candidate).toBeUndefined();
    }
  });

  it("finds OneNote deep links in process.argv / second-instance command lines", () => {
    const valid = noxOpen({ title: "Lecture 1" });
    expect(findOneNoteDeepLink(["/usr/bin/nox", "--ozone-platform=wayland", valid])).toBe(valid);
    expect(findOneNoteDeepLink([valid])).toBeUndefined(); // skips argv[0]
    expect(findOneNoteDeepLink(["/usr/bin/nox", "nox://app/index.html", "--flag"])).toBeUndefined();
  });
});

describe("resolvePage & resolveOneNoteDeepLink", () => {
  const legacyPages: OneNotePageCandidate[] = [
    { id: "a", title: "Ä & B", link: { pageId: "{{" + GUID_A + "},1}", sectionName: "Art" } as OneNoteLink },
    { id: "b", title: "Ä & B", link: { pageId: "other", sectionName: "Math" } as OneNoteLink },
  ];

  const syncedPages: OneNotePageCandidate[] = [
    {
      id: "art-1",
      title: "Ä & B",
      modified: 1000,
      created: 100,
      link: makeLink({
        pageId: `{{${GUID_A}},1}`,
        sectionPath: "/sites/Team/Shared Documents/School/Art.one",
        sectionName: "Art",
      }),
    },
    {
      id: "math-1",
      title: "Ä & B",
      modified: 2000,
      created: 200,
      link: makeLink({
        pageId: `{{${GUID_B}},1}`,
        sectionPath: "/sites/Team/Shared Documents/School/Math.one",
        sectionName: "Math",
      }),
    },
    {
      id: "math-2",
      title: "Homework",
      modified: 5000,
      created: 300,
      link: makeLink({
        pageId: `{{${GUID_C}},1}`,
        sectionPath: "/sites/Team/Shared Documents/School/Math.one",
        sectionName: "Math",
      }),
    },
    {
      id: "other-tenant-math",
      title: "Homework",
      modified: 9000,
      created: 400,
      link: makeLink({
        siteUrl: "https://other.sharepoint.com/sites/Team",
        notebookId: "/sites/Team/Shared Documents/School",
        notebookName: "School",
        sectionPath: "/sites/Team/Shared Documents/School/Math.one",
        sectionName: "Math",
        pageId: "{{22222222-3333-4444-8555-666666666666},1}",
      }),
    },
  ];

  it("keeps legacy nox-onenote://open compatibility", () => {
    expect(resolvePage("nox-onenote://open?pageId=1-" + GUID_A.toUpperCase() + "!5&title=Old", legacyPages)).toBe("a");
    const url = "nox-onenote://open?title=%C3%84+%26+B";
    expect(resolvePage(url, legacyPages)).toBeUndefined();
    expect(resolvePage(url + "&section=Math", legacyPages)).toBe("b");
    expect(resolvePage(url, legacyPages.slice(0, 1))).toBe("a");
    expect(resolvePage(url.replace("open", "delete"), legacyPages)).toBeUndefined();
  });

  it("priority 1: matches exact pageId GUID and prefers matching sectionPath when duplicated", () => {
    const duplicated: OneNotePageCandidate[] = [
      syncedPages[0]!,
      {
        ...syncedPages[1]!,
        id: "math-copy",
        link: makeLink({
          pageId: `{{${GUID_A}},1}`,
          sectionPath: "/sites/Team/Shared Documents/School/Math.one",
          sectionName: "Math",
        }),
      },
    ];
    const url = noxOpen({
      url: `https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one#Renamed&page-id={${GUID_A}}&end`,
    });
    expect(resolveOneNoteDeepLink(url, duplicated)).toMatchObject({
      status: "matched",
      id: "math-copy",
      match: "pageId",
    });
  });

  it("priority 2: matches sectionPath + siteUrl origin + title when pageId is absent or differs", () => {
    const url = noxOpen({
      url: "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one#%C3%84%20%26%20B&page-id={00000000-0000-4000-8000-000000000000}&end",
    });
    expect(resolveOneNoteDeepLink(url, syncedPages)).toMatchObject({
      status: "matched",
      id: "math-1",
      match: "sectionPath+title",
    });

    // Different SharePoint origin matches the other tenant's note, not contoso's.
    const otherTenantUrl = noxOpen({
      url: "https://other.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one#Homework&end",
    });
    expect(resolveOneNoteDeepLink(otherTenantUrl, syncedPages)).toMatchObject({
      status: "matched",
      id: "other-tenant-math",
      match: "sectionPath+title",
    });
  });

  it("falls back to fragment title when explicit title is Teams link anchor text", () => {
    const url = noxOpen({
      url: "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one#Homework&end",
      title: "Click here for notes",
    });
    expect(resolveOneNoteDeepLink(url, syncedPages)).toMatchObject({
      status: "matched",
      id: "math-2",
      match: "sectionPath+title",
    });
  });

  it("priority 3: resolves Doc.aspx wd=target(...) by title narrowed by section & origin when Graph GUID differs", () => {
    const docUrl =
      "https://contoso.sharepoint.com/sites/Team/_layouts/15/Doc.aspx" +
      `?sourcedoc={${SEC_GUID}}&wd=target(Math.one|${SEC_GUID}/%C3%84%20%26%20B|00000000-0000-4000-8000-000000000000/)`;
    expect(resolveOneNoteDeepLink(noxOpen({ url: docUrl }), syncedPages)).toMatchObject({
      status: "matched",
      id: "math-1",
      match: "title",
    });
  });

  it("priority 4: opens most recently modified page for .one section-only links", () => {
    const sectionUrl =
      "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one";

    // No title
    expect(resolveOneNoteDeepLink(noxOpen({ url: sectionUrl }), syncedPages)).toMatchObject({
      status: "matched",
      id: "math-2",
      match: "section",
    });

    // Title equals section filename ("Math.one") or stem ("Math")
    expect(
      resolveOneNoteDeepLink(noxOpen({ url: sectionUrl, title: "Math.one", section: "Math" }), syncedPages),
    ).toMatchObject({
      status: "matched",
      id: "math-2",
      match: "section",
    });
    expect(
      resolveOneNoteDeepLink(noxOpen({ url: sectionUrl, title: "Math" }), syncedPages),
    ).toMatchObject({
      status: "matched",
      id: "math-2",
      match: "section",
    });
  });

  it("priority 4: opens section-only Doc.aspx wd=target(Section.one|secGuid/) when section is unique", () => {
    const docUrl =
      "https://contoso.sharepoint.com/sites/Team/_layouts/15/Doc.aspx" +
      `?sourcedoc={${SEC_GUID}}&wd=target(Art.one|${SEC_GUID}/)`;
    expect(resolveOneNoteDeepLink(noxOpen({ url: docUrl }), syncedPages)).toMatchObject({
      status: "matched",
      id: "art-1",
      match: "section",
    });
  });

  it("priority 4: opens notebook folder URLs by picking most recently modified page", () => {
    const notebookUrl =
      "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School";
    expect(
      resolveOneNoteDeepLink(noxOpen({ url: notebookUrl, title: "School" }), syncedPages),
    ).toMatchObject({
      status: "matched",
      id: "math-2",
      match: "notebook",
    });
  });

  it("opens the linked notebook, not a page elsewhere that has the notebook's name", () => {
    const pages: OneNotePageCandidate[] = [
      {
        id: "science-page",
        title: "Biology",
        link: makeLink({
          notebookId: "/sites/Team/Shared Documents/Science",
          notebookName: "Science",
          sectionPath: "/sites/Team/Shared Documents/Science/Topics.one",
          sectionName: "Topics",
        }),
      },
      {
        id: "biology-page",
        title: "Cells",
        link: makeLink({
          notebookId: "/sites/Team/Shared Documents/Biology",
          notebookName: "Biology",
          sectionPath: "/sites/Team/Shared Documents/Biology/Notes.one",
          sectionName: "Notes",
        }),
      },
    ];
    const url = noxOpen({
      url: "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/Biology",
      title: "Biology",
    });
    expect(resolveOneNoteDeepLink(url, pages)).toMatchObject({
      status: "matched",
      id: "biology-page",
      match: "notebook",
    });
    // The same with several pages of that name elsewhere, and with the notebook not synced.
    const twice = [pages[0]!, { ...pages[0]!, id: "science-page-2" }];
    expect(resolveOneNoteDeepLink(url, [...twice, pages[1]!])).toMatchObject({ id: "biology-page" });
    expect(resolveOneNoteDeepLink(url, pages.slice(0, 1)).status).toBe("not-found");
    expect(resolveOneNoteDeepLink(url, twice).status).toBe("not-found");
  });

  it("ignores a Teams tab label on a notebook folder URL, but not a page named in the URL", () => {
    const notebookUrl = "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School";
    expect(
      resolveOneNoteDeepLink(noxOpen({ url: notebookUrl, title: "Class notes" }), syncedPages),
    ).toMatchObject({ status: "matched", id: "math-2", match: "notebook" });
    expect(
      resolveOneNoteDeepLink(noxOpen({ url: `${notebookUrl}#Missing%20Page&end` }), syncedPages).status,
    ).toBe("not-found");
  });

  it("does not take onenote.com for the page's SharePoint site", () => {
    const parsed = parseOneNoteDeepLink(
      noxOpen({ url: "https://www.onenote.com/notebooks/abc", title: "Homework" }),
    )!;
    expect(parsed.siteOrigin).toBeUndefined();
    expect(parsed.folderPath).toBeUndefined();
    expect(
      resolveOneNoteDeepLink(parsed.raw, syncedPages.slice(0, 3)),
    ).toMatchObject({ status: "matched", id: "math-2", match: "title" });
    // Personal OneDrive is a different site: a page with the same title is another page.
    expect(
      resolveOneNoteDeepLink(
        noxOpen({ url: "https://onedrive.live.com/edit.aspx?resid=1", title: "Homework" }),
        syncedPages.slice(0, 3),
      ).status,
    ).toBe("not-found");
  });

  it("does NOT fall back to section when a specific missing pageId or distinct page title was requested", () => {
    const sectionUrl =
      "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one";

    expect(
      resolveOneNoteDeepLink(
        noxOpen({ url: sectionUrl, pageId: "00000000-0000-4000-8000-000000000000" }),
        syncedPages,
      ).status,
    ).toBe("not-found");

    expect(
      resolveOneNoteDeepLink(
        noxOpen({ url: sectionUrl, title: "Nonexistent Page" }),
        syncedPages,
      ).status,
    ).toBe("not-found");
  });
});

describe("identifiesPage & browserUrl", () => {
  const parse = (params: Record<string, string>) => parseOneNoteDeepLink(noxOpen(params))!;

  it("knows that a bare sharing link names no page", () => {
    const share = "https://contoso.sharepoint.com/:o:/s/Math/Eabc123?e=xyz";
    expect(identifiesPage(parse({ url: share }))).toBe(false);
    expect(identifiesPage(parse({ url: "https://1drv.ms/o/s!AbCd" }))).toBe(false);
    expect(identifiesPage(parse({ url: "https://www.onenote.com/classnotebook" }))).toBe(false);
    expect(identifiesPage(parse({ url: share, title: "Homework" }))).toBe(true);
    expect(
      identifiesPage(parse({ url: "https://contoso.sharepoint.com/sites/Team/Docs/Math.one" })),
    ).toBe(true);
  });

  it("prefers the web address and shows .one files instead of downloading them", () => {
    const file = "https://contoso.sharepoint.com/sites/Team/Docs/Math.one";
    const web = "https://contoso.sharepoint.com/sites/Team/_layouts/15/Doc.aspx?sourcedoc=1";
    expect(browserUrl(parse({ url: file, webUrl: web }))).toBe(web);
    expect(browserUrl(parse({ url: `${file}#Week%201&end` }))).toBe(`${file}?web=1#Week%201&end`);
    expect(browserUrl(parse({ url: `${file}?web=0` }))).toBe(`${file}?web=0`);
    expect(browserUrl(parse({ title: "Homework" }))).toBeUndefined();
  });
});

describe("notebook and section targeting helpers", () => {
  const notebooks: OneNoteNotebook[] = [
    {
      id: "/sites/Team/Shared Documents/School",
      name: "School",
      siteUrl: "https://contoso.sharepoint.com/sites/Team",
      folder: "/sites/Team/Shared Documents/School",
    },
  ];
  const sections: SyncSectionMeta[] = [
    {
      notebookId: "/sites/Team/Shared Documents/School",
      notebookName: "School",
      siteUrl: "https://contoso.sharepoint.com/sites/Team",
      sectionPath: "/sites/Team/Shared Documents/School/Art.one",
      sectionName: "Art",
      groupPath: [],
    },
    {
      notebookId: "/sites/Team/Shared Documents/School",
      notebookName: "School",
      siteUrl: "https://contoso.sharepoint.com/sites/Team",
      sectionPath: "/sites/Team/Shared Documents/School/Math.one",
      sectionName: "Math",
      groupPath: [],
    },
  ];

  it("matches discovered notebook by SharePoint path and origin", () => {
    const parsed = parseOneNoteDeepLink(
      noxOpen({
        url: "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one",
      }),
    )!;
    expect(findMatchingNotebook(parsed, notebooks)?.name).toBe("School");

    const otherOrigin = parseOneNoteDeepLink(
      noxOpen({
        url: "https://other.sharepoint.com/sites/Team/Shared%20Documents/School/Math.one",
      }),
    )!;
    expect(findMatchingNotebook(otherOrigin, notebooks)).toBeUndefined();
  });

  it("narrows sections to download when sectionPath or section is known", () => {
    const byPath = parseOneNoteDeepLink(
      noxOpen({
        url: "https://contoso.sharepoint.com/sites/Team/Shared%20Documents/School/math.one",
      }),
    )!;
    const pathResult = selectMatchingSections(byPath, sections);
    expect(pathResult.targeted).toBe(true);
    expect(pathResult.sections.map((s) => s.sectionName)).toEqual(["Math"]);

    const byTitleOnly = parseOneNoteDeepLink(noxOpen({ title: "Some Page" }))!;
    const allResult = selectMatchingSections(byTitleOnly, sections);
    expect(allResult.targeted).toBe(false);
    expect(allResult.sections).toHaveLength(2);
  });
});
