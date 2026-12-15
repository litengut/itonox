import { describe, expect, it } from "vitest";
import { levelTarget, oneNoteOpenUrls, oneNotePath, pageTarget } from "../src/links";
import type { OneNoteLink } from "../src/types";

const link = {
  siteUrl: "https://contoso.sharepoint.com/sites/Mathe",
  notebookId: "/sites/Mathe/SiteAssets/Mathe Notizbuch",
  notebookName: "Mathe Notizbuch",
  groupPath: ["_Inhaltsbibliothek"],
  sectionName: "Wiederholung",
  sectionPath: "/sites/Mathe/SiteAssets/Mathe Notizbuch/_Inhaltsbibliothek/Wiederholung.one",
  pageId: "{{bff0fef8-96a1-2540-84d1-31391917acff},1}",
} as OneNoteLink;

describe("oneNoteOpenUrls", () => {
  it("opens a page in the app and its section on the web", () => {
    expect(oneNoteOpenUrls(pageTarget(link, "Übung 1"))).toEqual({
      app:
        "onenote:https://contoso.sharepoint.com/sites/Mathe/SiteAssets/Mathe%20Notizbuch/_Inhaltsbibliothek/Wiederholung.one" +
        "#%C3%9Cbung%201&page-id={bff0fef8-96a1-2540-84d1-31391917acff}&end",
      web: "https://contoso.sharepoint.com/sites/Mathe/SiteAssets/Mathe%20Notizbuch/_Inhaltsbibliothek/Wiederholung.one?web=1",
    });
  });

  it("opens each level of the path", () => {
    expect(oneNotePath(link)).toEqual(["Mathe Notizbuch", "_Inhaltsbibliothek", "Wiederholung"]);
    expect(levelTarget(link, 0).path).toBe(link.notebookId);
    expect(levelTarget(link, 1).path).toBe(
      "/sites/Mathe/SiteAssets/Mathe Notizbuch/_Inhaltsbibliothek",
    );
    expect(levelTarget(link, 2).path).toBe(link.sectionPath);
    expect(oneNoteOpenUrls(levelTarget(link, 0)).web).toBe(
      "https://contoso.sharepoint.com/sites/Mathe/SiteAssets/Mathe%20Notizbuch",
    );
  });

  it("refuses anything off the SharePoint site", () => {
    expect(() => oneNoteOpenUrls({ siteUrl: "http://contoso.sharepoint.com/sites/Mathe", path: link.sectionPath })).toThrow();
    expect(() => oneNoteOpenUrls({ siteUrl: link.siteUrl, path: "/sites/Other/x.one" })).toThrow();
    expect(() => oneNoteOpenUrls({ siteUrl: link.siteUrl, path: "/sites/Mathe/../Other/x.one" })).toThrow();
  });
});
