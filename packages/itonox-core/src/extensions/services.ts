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

export const ServicesContext = createContext<Services>();

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices() outside a ServicesContext");
  return services;
}
