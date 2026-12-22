import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExtensionHost,
  defineExtension,
  defineExtensionPoint,
  points,
  type AnyExtension,
  type ExtensionHost as TypedHost,
  type Services,
} from "../src/extensions";
import type { PreferenceStore } from "../src/preferences";
import { createEventBus } from "../src/reactive";

vi.mock("../src/preferences", () => ({
  readPreference: () => undefined,
  writePreference: () => {},
}));

function memoryPreferences(): PreferenceStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: (key) => data[key],
    set: (key, value) => {
      if (value === undefined) delete data[key];
      else data[key] = value;
    },
  };
}

const fakeUi: Services["ui"] = {
  appearance: () => "light",
  setAppearance: () => {},
  form: () => null,
  ask: () => {},
  closeForm: () => {},
  message: () => {},
  messageText: () => "",
  paletteOpen: () => false,
  setPaletteOpen: () => {},
  paletteQuery: () => "",
  setPaletteQuery: () => {},
  openSettings: () => {},
  closeSettings: () => {},
  settingsOpen: () => false,
  settingsSection: () => "appearance",
  markdownPreview: () => false,
  setMarkdownPreview: () => {},
};

type ExtensionHost = TypedHost<readonly AnyExtension[]>;

const point = defineExtensionPoint<{ id: string }>("test", {
  validate: (item, existing) => {
    if (existing.some((other) => other.id === item.id)) throw new Error("dup");
  },
});

function setup() {
  const events = createEventBus();
  const preferences = memoryPreferences();
  const host = createExtensionHost<readonly AnyExtension[]>({
    events,
    preferences,
    main: () => ({ invoke: async () => undefined, on: () => () => {} }),
  });
  return { events, preferences, host };
}

let uninstall: (() => void) | undefined;
afterEach(() => {
  uninstall?.();
  uninstall = undefined;
  flush();
});

const install = (host: ExtensionHost, exts: Parameters<ExtensionHost["install"]>[0], services: Partial<Services> = {}) => {
  uninstall = host.install(exts, services);
  flush();
};
const ids = () => point.items().map((item) => item.id);

describe("extension host", () => {
  it("contributes and disposes on disable, re-activating on enable", () => {
    const { host, preferences } = setup();
    const a = defineExtension({
      id: "a",
      name: "A",
      activate: (ext) => void ext.contribute(point, { id: "a.one" }),
    });
    install(host, [a]);
    expect(ids()).toEqual(["a.one"]);
    host.setEnabled("a", false);
    flush();
    expect(ids()).toEqual([]);
    expect(host.enabled("a")).toBe(false);
    expect(preferences.data.extensions).toEqual({ a: false });
    host.setEnabled("a", true);
    flush();
    expect(ids()).toEqual(["a.one"]);
  });

  it("honors disabled preferences before activation and reconciles every same-tick toggle", () => {
    const { host, preferences } = setup();
    preferences.data.extensions = { a: false };
    const calls: string[] = [];
    const a = defineExtension({
      id: "a",
      name: "A",
      activate(ext) {
        calls.push("start");
        ext.track(() => calls.push("stop"));
        ext.contribute(point, { id: "a.one" });
      },
    });
    install(host, [a]);
    expect(calls).toEqual([]);
    host.setEnabled("a", true);
    host.setEnabled("a", false);
    host.setEnabled("a", true);
    expect(calls).toEqual(["start", "stop", "start"]);
    flush();
    expect(ids()).toEqual(["a.one"]);
  });

  it("cascades requires and activates in list order", () => {
    const { host } = setup();
    const order: string[] = [];
    const make = (id: string, requires?: string[]) =>
      defineExtension({ id, name: id, requires, activate: () => void order.push(id) });
    install(host, [make("base"), make("dep", ["base"]), make("orphan", ["missing"]), make("early", ["late"]), make("late")]);
    expect(order).toEqual(["base", "dep", "late"]);
    expect(host.active("orphan")).toBe(false);
    host.setEnabled("base", false);
    flush();
    expect(host.active("dep")).toBe(false);
    expect(host.enabled("dep")).toBe(true);
    host.setEnabled("base", true);
    flush();
    expect(host.active("dep")).toBe(true);
  });

  it("ignores setEnabled for locked extensions", () => {
    const { host } = setup();
    const locked = defineExtension({ id: "core", name: "Core", locked: true, activate: () => {} });
    install(host, [locked]);
    host.setEnabled("core", false);
    flush();
    expect(host.enabled("core")).toBe(true);
    expect(host.active("core")).toBe(true);
  });

  it("rejects ids without the owner prefix, except for locked extensions", () => {
    const { host } = setup();
    const errors: string[] = [];
    uninstall = host.install(
      [
        defineExtension({ id: "git", name: "Git", activate: (ext) => ext.contribute(point, { id: "git.sync" }) }),
        defineExtension({ id: "bad", name: "Bad", activate: (ext) => ext.contribute(point, { id: "other.sync" }) }),
        defineExtension({ id: "colon", name: "Colon", activate: (ext) => ext.contribute(point, { id: "colon:x" }) }),
        defineExtension({ id: "builtin", name: "B", locked: true, activate: (ext) => ext.contribute(point, { id: "canvas" }) }),
      ],
      {},
      { onError: (id) => errors.push(id) },
    );
    flush();
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(ids().sort()).toEqual(["canvas", "colon:x", "git.sync"]);
    expect(errors).toEqual(["bad"]);
    expect(host.active("bad")).toBe(false);
  });

  it("checks property.id for property contributions", () => {
    const { host } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const errors: string[] = [];
    uninstall = host.install(
      [
        defineExtension({
          id: "git",
          name: "Git",
          activate: (ext) =>
            ext.contribute(points.properties, {
              property: { id: "title", key: "title", name: "Title", type: { id: "custom:text" }, access: "editable" },
              stored: true,
            }),
        }),
      ],
      {},
      { onError: (id) => errors.push(id) },
    );
    expect(errors).toEqual(["git"]);
  });

  it("enforces point validation (duplicates)", () => {
    const { host } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const errors: string[] = [];
    uninstall = host.install(
      [
        defineExtension({
          id: "x",
          name: "X",
          activate: (ext) => {
            ext.contribute(point, { id: "x.a" });
            ext.contribute(point, { id: "x.a" });
          },
        }),
      ],
      {},
      { onError: (id) => errors.push(id) },
    );
    flush();
    expect(errors).toEqual(["x"]);
    expect(ids()).toEqual([]);
  });

  it("provides a service and removes it on disable", () => {
    const { host } = setup();
    const services: Partial<Services> = {};
    const service = fakeUi;
    install(
      host,
      [defineExtension({ id: "p", name: "P", activate: (ext) => void ext.provide("ui", service) })],
      services,
    );
    expect(services.ui).toBe(service);
    host.setEnabled("p", false);
    flush();
    expect(services.ui).toBeUndefined();
  });

  it("delivers events, isolates bad listeners and unsubscribes on disable", () => {
    const { host, events } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[][] = [];
    install(host, [
      defineExtension({
        id: "e",
        name: "E",
        activate: (ext) => {
          ext.on("notes.saved", () => {
            throw new Error("boom");
          });
          ext.on("notes.saved", ({ ids }) => void seen.push(ids));
        },
      }),
    ]);
    events.emit("notes.saved", { ids: ["n1"] });
    expect(seen).toEqual([["n1"]]);
    host.setEnabled("e", false);
    flush();
    events.emit("notes.saved", { ids: ["n2"] });
    expect(seen).toEqual([["n1"]]);
  });

  it("namespaces extension preferences", () => {
    const { host, preferences } = setup();
    install(host, [
      defineExtension({ id: "pref", name: "P", activate: (ext) => ext.preferences.set("a", 1) }),
    ]);
    expect(preferences.data["ext.pref.a"]).toBe(1);
  });

  it("refuses overwriting an already-provided service", () => {
    const { host } = setup();
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ui = fakeUi;
    host.install(
      [
        defineExtension({ id: "a", name: "A", activate: (ext) => ext.provide("ui", ui) }),
        defineExtension({ id: "b", name: "B", activate: (ext) => ext.provide("ui", ui) }),
      ],
      {},
      { onError: (id) => errors.push(id) },
    );
    expect(errors).toEqual(["b"]);
  });
});
