import { createSignal, flush } from "solid-js";
import { nox } from "@nox/core/bridge";
import { noteTitle, type Note } from "@nox/core/notes";
import {
  createPropertyCatalog,
  type CustomPropertyType,
  type SavedProperty,
} from "@nox/core/properties";
import {
  emptyPropertyConfig,
  migratePropertiesFile,
  type PropertyConfig as StoredPropertyConfig,
} from "@nox/library/propertiesFile";
import type { PropertyConfig, PropertyMigration } from "@nox/library/types";
import { migrateNestedAITags } from "@nox/query/aiIndex";
import { readableError } from "@nox/ui/errors";
import { parseNotes } from "./noteService";

/** What the property config needs from the app: a small, explicit surface instead of the store. */
export type PropertyConfigHost = {
  /** The current notes, always up to date (not the signal). */
  latestNotes: () => Note[];
  commit: (next: Note[]) => void;
  /** Whether property changes are refused: the library is not loaded or is locked. */
  locked: () => boolean;
  setMessage: (message: string) => void;
  /** Called after the property config was written. */
  onSaved: () => void;
  /** The tags hidden on Overview cards, always up to date. */
  hiddenTags: () => string[];
  /** Takes the hidden tags of a loaded config. */
  loadHiddenTags: (value: unknown) => void;
  /** Shows the hidden tags taken by `loadHiddenTags`. */
  publishHiddenTags: () => void;
};

/** One-time library migrations, listed in the property config. */
const magicTagsMigration = "magic-tags-to-properties";
const flatAITagsMigration = "split-nested-ai-tags";

/**
 * The saved properties and custom types, the property catalog built from them,
 * and the property config file: loading it (with its one-time migrations) and
 * saving it, retrying a failed save with the next one.
 */
export function createPropertyConfig(host: PropertyConfigHost) {
  // Plain state: handlers read these right after writing.
  let migratedNow = new Set<string>();
  let propertySaveFailed = false;
  let propertiesLoaded = false;
  let latestPropertySave: Promise<void> = Promise.resolve();

  const [savedProperties, setSavedProperties] = createSignal<readonly SavedProperty[]>(
    [],
    { ownedWrite: true },
  );
  const [customTypes, setCustomTypes] = createSignal<readonly CustomPropertyType[]>([], {
    ownedWrite: true,
  });
  const catalog = createPropertyCatalog({
    saved: savedProperties,
    customTypes,
    save: saveProperties,
    locked: host.locked,
    notes: host.latestNotes,
    commit: host.commit,
    noteLabel: noteTitle,
    // Tag values are names, so a tag option's ID is its name.
    optionId: (property, label) => (property.id === "tags" ? label : crypto.randomUUID()),
  });

  function propertyConfig(properties = savedProperties()): PropertyConfig {
    return {
      version: 3,
      properties: [...properties],
      customTypes: [...customTypes()],
      hiddenOverviewTags: host.hiddenTags(),
      migrated: [...migratedNow],
    };
  }
  function persistPropertyConfig(properties = savedProperties()) {
    if (!propertiesLoaded) return latestPropertySave;
    const snapshot = propertyConfig(properties);
    latestPropertySave = latestPropertySave
      .then(() => nox.savePropertyConfig(snapshot))
      .then(() => {
        propertySaveFailed = false;
        host.onSaved();
      })
      .catch((error) => {
        propertySaveFailed = true;
        host.setMessage(`Could not save properties. ${readableError(error)}`);
      });
    return latestPropertySave;
  }

  /** The saved properties and custom types of a file, checked against the registered types. */
  function loadStoredProperties(config: StoredPropertyConfig) {
    const custom = config.customTypes.flatMap((stored): CustomPropertyType[] => {
      const base = catalog.parseType(stored.base);
      return base ? [{ ...stored, base }] : [];
    });
    // Register custom types first so properties referencing `custom:*` validate against them.
    setCustomTypes(custom);
    flush();
    const saved = config.properties.flatMap((stored): SavedProperty[] => {
      const type = catalog.parseType(stored.type);
      if (!type) {
        console.warn(`Ignoring property “${stored.name}”: its type settings are invalid.`);
        return [];
      }
      return [{ ...stored, type }];
    });
    setSavedProperties(saved);
    flush();
  }

  async function loadLibraryNotes(raw: string | null, rawNotes: Note[]) {
    let loadedFile: ReturnType<typeof migratePropertiesFile> | undefined;
    if (raw !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("Unrecognized library properties format.");
      }
      loadedFile = migratePropertiesFile(parsed);
    }
    const { config, legacy } = loadedFile ?? { config: emptyPropertyConfig, legacy: false };
    host.loadHiddenTags(config.hiddenOverviewTags);
    loadStoredProperties(config);
    const migrations = new Set([...(config.migrated ?? []), magicTagsMigration]);
    const changes: PropertyMigration["notes"] = [];
    let items = rawNotes;
    if (!migrations.has(flatAITagsMigration)) {
      items = rawNotes.map((note) => {
        const next = migrateNestedAITags(note);
        if (next !== note) {
          changes.push({
            id: note.id,
            kind: String(note.properties.kind),
            previousProperties: note.properties,
            properties: next.properties,
          });
        }
        return next;
      });
      migrations.add(flatAITagsMigration);
    }
    if (raw === null || legacy || !config.migrated?.includes(flatAITagsMigration)) {
      await nox.migrateProperties({
        config: { ...config, migrated: [...migrations] },
        notes: changes,
      });
    }
    migratedNow = migrations;
    host.publishHiddenTags();
    return parseNotes(items);
  }

  function saveProperties(next: SavedProperty[]) {
    setSavedProperties(next);
    // The signal still holds the previous definitions until Solid flushes.
    void persistPropertyConfig(next);
  }

  return {
    catalog,
    /** Reads the property config file's text and migrates the raw notes with it. */
    loadLibraryNotes,
    /** From here on changes are written to disk (before this the config still holds defaults). */
    markLoaded: () => {
      propertiesLoaded = true;
    },
    /** Writes the config, now or after the pending write. */
    persist: persistPropertyConfig,
    /** The pending write, which resolves once it is on disk. */
    latestSave: () => latestPropertySave,
    /**
     * Before notes are written: waits for the pending write and retries a
     * failed one, since the notes depend on the config.
     */
    ensureSaved: async () => {
      await latestPropertySave;
      // Retry a failed property config first; the notes depend on it.
      if (propertySaveFailed) await persistPropertyConfig();
      if (propertySaveFailed)
        throw new Error("Could not save property definitions.");
    },
    /** Writes the config again after a failed save, and forgets the failure. */
    rewriteIfFailed: async () => {
      if (propertySaveFailed) await nox.savePropertyConfig(propertyConfig());
      propertySaveFailed = false;
    },
  };
}

export type PropertyConfigState = ReturnType<typeof createPropertyConfig>;
