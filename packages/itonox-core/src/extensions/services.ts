import { createContext, useContext, type Accessor } from "solid-js";
import type {
  ChangeOrigin,
  Note,
  NoteId,
  NoteKind,
  NoteKinds,
  NoteOf,
} from "../notes/types";
import type {
  PropertyCatalog,
  PropertyId,
  PropertyValue,
  PropertyValues,
} from "../properties/types";
import type { SpacesService } from "../spaces/types";
import type { CommandService } from "../commands/types";

/** A text prompt dialog (rename, add tag, confirmations). */
export type Form = {
  title: string;
  /** Field label; an empty label shows a confirmation without a field. */
  label: string;
  value: string;
  detail?: string;
  /** Label of the confirm button; defaults to the title's first word. */
  confirmLabel?: string;
  destructive?: boolean;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (value: string) => void;
  cancel?: () => void;
};

export type NoteService = {
  all: Accessor<readonly Note[]>;
  byId: Accessor<ReadonlyMap<NoteId, Note>>;
  get: (id: NoteId) => Note | undefined;
  /** Untracked; includes unflushed writes. */
  latest: () => readonly Note[];
  /** Apply initial fields over the kind's defaults and set kind, created and modified. */
  create: <K extends NoteKind>(
    kind: K,
    init?: { properties?: PropertyValues } & Partial<NoteKinds[K]>,
  ) => NoteOf<K>;
  /** Any change, including owner-written hidden properties; bumps `modified`. */
  update: (
    id: NoteId,
    change: (note: Note) => Note,
    origin?: ChangeOrigin,
  ) => void;
  /** The user/agent path: refuses readonly and hidden properties. */
  setProperty: (
    id: NoteId,
    prop: PropertyId,
    value: PropertyValue | undefined,
  ) => boolean;
  remove: (id: NoteId, opts?: { ask?: boolean }) => void;
  /** Bulk change (sync). */
  commit: (next: readonly Note[], origin: ChangeOrigin) => void;
  /** Waits for pending saves; false when the last one failed. */
  saved: () => Promise<boolean>;
};

export type UiService = {
  ask: (form: Form) => void;
  message: (text: string) => void;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  settingsOpen: Accessor<boolean>;
};

export type LibraryService = {
  ready: Accessor<boolean>;
  busy: Accessor<boolean>;
  /** Runs `task` with editing paused; undefined without running while another operation runs. */
  withLock: <T>(task: () => Promise<T>) => Promise<T | undefined>;
  reload: () => Promise<void>;
};

/** Open interface: packages add their own services by augmentation. */
export interface Services {
  notes: NoteService;
  properties: PropertyCatalog;
  spaces: SpacesService;
  commands: CommandService;
  ui: UiService;
  library: LibraryService;
}

/** Services the app provides before any extension activates. */
export type CoreProvidedServices =
  | "notes"
  | "properties"
  | "spaces"
  | "commands"
  | "ui"
  | "library";

/**
 * The services object provided to the app (`ServicesContext` / `useServices()`):
 * all core services are present; extension-provided services are optional
 * because their extension may be disabled.
 */
export type CoreServices = Pick<Services, CoreProvidedServices> & Partial<Services>;

/**
 * Service name -> id of the extension that provides it. A package that adds a
 * service to `Services` also adds its owner here (in its `augment.ts`), so the
 * service is required, not optional, for extensions that `requires` the owner.
 */
export interface ServiceOwners {}

type OwnedServiceNames<Requires extends readonly string[]> = {
  [N in Extract<keyof ServiceOwners, keyof Services>]: ServiceOwners[N] extends Requires[number] ? N : never;
}[Extract<keyof ServiceOwners, keyof Services>];

/**
 * What `ext.services` holds for an extension that requires `Requires`: the
 * core services the app provides, plus the services of required extensions;
 * everything else is optional. Plain `Partial<Services>` when not specific.
 */
export type ServicesFor<Requires extends readonly string[]> = string extends Requires[number]
  ? Partial<Services>
  : Pick<Services, CoreProvidedServices> & Partial<Services> & Pick<Services, OwnedServiceNames<Requires>>;

export const ServicesContext = createContext<CoreServices>();

export function useServices(): CoreServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices() outside a ServicesContext");
  return services;
}

/** The note shown in the active tab, if any. */
export function activeNoteOf(
  services: Pick<Services, "notes" | "spaces">,
): Note | undefined {
  const tab = services.spaces.activeTab();
  return tab?.ref.type === "note" ? services.notes.get(tab.ref.id) : undefined;
}
