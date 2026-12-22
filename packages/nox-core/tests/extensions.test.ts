import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExtensionHost,
  type AnyExtension,
  defineExtension,
  extensionDialogOpen,
  fileImporterFor,
  pickSyncProvider,
  points,
  type SyncProvider,
} from "../src/extensions";
import { settingsSections } from "../src/settingsSections";
import { noteTitle, type Note } from "@nox/core/notes";
import { testNote } from "@nox/core/testing";
import { createEventBus } from "../src/reactive/events";

vi.mock("../src/preferences", () => {
  const prefs: Record<string, unknown> = {};
  return {
    readPreference: (key: string) => prefs[key],
    writePreference: (key: string, value: unknown) => {
      prefs[key] = value;
    },
  };
});

const Empty = () => null;

let uninstall: (() => void) | undefined;
afterEach(() => {
  uninstall?.();
  uninstall = undefined;
  flush();
});

describe("contributions through the host", () => {
  it("lists settings sections by order and reports open dialogs, until disabled", () => {
    const section = (id: `sample.${string}`, order: number) => ({
      id,
      label: id,
      hint: "",
      description: "",
      icon: [],
      order,
      component: Empty,
    });
    const sample = defineExtension({
      id: "sample",
      name: "Sample",
      activate(ext) {
        ext.contribute(points.settingsSections, section("sample.b", 20));
        ext.contribute(points.settingsSections, section("sample.a", 10));
        ext.contribute(points.dialogs, { component: Empty, open: () => true });
      },
    });
    const host = createExtensionHost<readonly AnyExtension[]>({ events: createEventBus() });
    uninstall = host.install([sample], {});
    flush();
    expect(settingsSections().map((s) => s.id)).toEqual(["sample.a", "sample.b"]);
    expect(extensionDialogOpen()).toBe(true);
    host.setEnabled("sample", false);
    flush();
    expect(settingsSections()).toEqual([]);
    expect(extensionDialogOpen()).toBe(false);
  });
});

it("keeps `always` contributions while the extension is off", () => {
  const link = { source: "sample", linkProperty: "sample:link" };
  const sample = defineExtension({
    id: "sample",
    name: "Sample",
    always(ext) {
      ext.contribute(points.syncLinks, link);
    },
    activate() {},
  });
  const host = createExtensionHost<readonly AnyExtension[]>({ events: createEventBus() });
  const remove = host.install([sample], {});
  host.setEnabled("sample", false);
  flush();
  expect(host.active("sample")).toBe(false);
  expect(points.syncLinks.items()).toEqual([link]);
  remove();
  flush();
  expect(points.syncLinks.items()).toEqual([]);
});

describe("pickSyncProvider", () => {
  const provider = (id: string, relevance: (note: Note | undefined) => number): SyncProvider => ({
    id,
    label: id,
    relevance,
    status: () => ({ label: id, title: id, icon: [], busy: false }),
    sync: () => {},
  });
  const git = provider("git", (note) => (note ? 1 : 0));
  const linked = provider("linked", (note) => (note && noteTitle(note) === "linked" ? 2 : 0));

  it("reports the most relevant provider, the first registered on a tie", () => {
    expect(pickSyncProvider([git, linked], testNote("1", { kind: "markdown", title: "linked" }))?.id).toBe("linked");
    expect(pickSyncProvider([git, linked], testNote("2", { kind: "markdown", title: "other" }))?.id).toBe("git");
    expect(pickSyncProvider([linked, git], undefined)?.id).toBe("linked");
    expect(pickSyncProvider([], undefined)).toBeUndefined();
  });
});

describe("fileImporterFor", () => {
  it("matches by MIME type or name extension, case-insensitively", () => {
    const pdf = { id: "pdf", extensions: [".pdf"], mimeTypes: ["application/pdf"], import: async () => {} };
    const file = (name: string, type = "") => new File([], name, { type });
    expect(fileImporterFor(file("Report.PDF"), [pdf])?.id).toBe("pdf");
    expect(fileImporterFor(file("scan", "application/pdf"), [pdf])?.id).toBe("pdf");
    expect(fileImporterFor(file("notes.md", "text/markdown"), [pdf])).toBeUndefined();
  });
});
