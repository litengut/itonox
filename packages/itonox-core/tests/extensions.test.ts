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
  setExtensionEnabled,
  type ExtensionApp,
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
