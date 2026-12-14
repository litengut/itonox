import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  builtinExtensions,
  createRegistry,
  defineExtension,
  dialogs,
  extensionDialogOpen,
  extensionSettingsSections,
  installExtensions,
  isExtensionEnabled,
  fileImporterFor,
  pickSyncProvider,
  setExtensionEnabled,
  type ExtensionApp,
  type SyncProvider,
} from "../src/extensions";
import { writePreference } from "../src/preferences";
import { settingsSections } from "../src/settingsSections";

vi.mock("../src/preferences", () => {
  const prefs: Record<string, unknown> = {};
  return {
    readPreference: (key: string) => prefs[key],
    writePreference: (key: string, value: unknown) => {
      prefs[key] = value;
    },
  };
});

const app = {} as ExtensionApp;
const Empty = () => null;

let uninstall: (() => void) | undefined;
afterEach(() => {
  uninstall?.();
  uninstall = undefined;
  flush();
});

describe("createRegistry", () => {
  it("adds entries and removes them with their disposer", () => {
    const registry = createRegistry<string>();
    const a = registry.register("a");
    const b = registry.register("a");
    flush();
    expect(registry.items()).toEqual(["a", "a"]);
    a();
    a();
    flush();
    expect(registry.items()).toEqual(["a"]);
    b();
    flush();
    expect(registry.items()).toEqual([]);
  });
});

describe("extensions", () => {
  const sample = defineExtension({
    id: "sample",
    name: "Sample",
    activate(ext) {
      ext.registerSettingsSection({
        id: "sample",
        label: "Sample",
        hint: "",
        description: "",
        icon: [],
        component: Empty,
      });
      ext.registerDialog({ component: Empty, open: () => true });
    },
  });

  it("activates enabled extensions and lists their settings section", () => {
    uninstall = installExtensions([sample], app);
    flush();
    expect(builtinExtensions()).toEqual([sample]);
    expect(isExtensionEnabled(sample)).toBe(true);
    expect(extensionSettingsSections().map((s) => s.id)).toEqual(["sample"]);
    expect(settingsSections().map((s) => s.id)).toContain("sample");
    expect(extensionDialogOpen()).toBe(true);
  });

  it("disposes everything an extension registered when it is disabled, and re-activates it", () => {
    const activate = vi.spyOn(sample, "activate");
    uninstall = installExtensions([sample], app);
    flush();
    setExtensionEnabled("sample", false);
    flush();
    expect(isExtensionEnabled(sample)).toBe(false);
    expect(extensionSettingsSections()).toEqual([]);
    expect(dialogs()).toEqual([]);
    expect(settingsSections().map((s) => s.id)).not.toContain("sample");

    setExtensionEnabled("sample", true);
    flush();
    expect(extensionSettingsSections().map((s) => s.id)).toEqual(["sample"]);
    expect(activate).toHaveBeenCalledTimes(2);
    activate.mockRestore();
  });

  it("keeps a disabled extension inactive on the next start", () => {
    writePreference("extensions", { sample: false });
    const activate = vi.spyOn(sample, "activate");
    uninstall = installExtensions([sample], app);
    flush();
    expect(activate).not.toHaveBeenCalled();
    expect(extensionSettingsSections()).toEqual([]);
    activate.mockRestore();
  });
});

describe("pickSyncProvider", () => {
  const provider = (id: string, relevance: (note: unknown) => number) =>
    ({ id, relevance }) as unknown as SyncProvider;
  const git = provider("git", (note) => (note ? 1 : 0));
  const linked = provider("linked", (note) => ((note as { linked?: boolean })?.linked ? 2 : 0));

  it("reports the most relevant provider, the first registered on a tie", () => {
    expect(pickSyncProvider([git, linked], { linked: true } as never)?.id).toBe("linked");
    expect(pickSyncProvider([git, linked], {} as never)?.id).toBe("git");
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
