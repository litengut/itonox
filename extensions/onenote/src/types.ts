import type { OneNoteOpenTarget } from "./links";
import type { OneNoteLink } from "./link";
export type { OneNoteLink };

export type OneNoteConfig = {
  clientId: string;
  tenant: string;
  sharePointOrigin: string;
};

export type OneNoteNotebook = {
  id: string;
  name: string;
  siteUrl: string;
  folder: string;
};

export type OneNoteState = {
  config: OneNoteConfig;
  signedInRead: boolean;
  signedInWrite: boolean;
  storageEncrypted?: boolean;
  notebooks: OneNoteNotebook[];
  selectedNotebookIds: string[];
  lastSyncedAt?: number;
};

export type OneNoteSignInStatus = {
  resource: "read" | "write";
  code: string;
  verificationUri: string;
};

export type SyncSectionMeta = {
  notebookId: string;
  notebookName: string;
  siteUrl: string;
  sectionPath: string;
  sectionName: string;
  groupPath: string[];
};

export type DownloadedSection = SyncSectionMeta & {
  eTag: string;
  bytes: Uint8Array;
  /** True when the user does not have SharePoint write access to this `.one` file. */
  readOnly?: boolean;
};

export type SectionListResult = {
  sections: SyncSectionMeta[];
  errors: string[];
  /** Notebook IDs that returned HTTP 401/403 when listing sections. */
  inaccessibleNotebookIds?: string[];
};

export type SectionDownloadResult =
  | { status: "unchanged"; readOnly?: boolean }
  | { status: "downloaded"; section: DownloadedSection }
  | { status: "no-access"; error: string };

export type OneNotePushImage = {
  elementId: string;
  objectId?: string;
  extension: "png" | "jpg";
  bytes: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OneNotePushRequest = {
  siteUrl: string;
  sectionPath: string;
  pageId: string;
  textEdits: Array<{
    pageId: string;
    objectId: string;
    text: string;
    expectedText: string;
  }>;
  newTextBoxes: Array<{
    id: string;
    text: string;
    x: number;
    y: number;
    width: number;
    fontSize?: number;
    markdown?: boolean;
  }>;
  images: OneNotePushImage[];
};

export type OneNotePushResult = {
  path: string;
  name: string;
  byteLength: number;
  eTag?: string;
  revision?: string;
  baselineText?: Record<string, string>;
  /** Maps local text-box element ID -> OneNote RichTextOENode objectId. */
  mappedTextBoxes?: Record<string, string>;
  /** Maps staged image unit key -> OneNote ImageNode objectId. */
  mappedImages?: Record<string, string>;
};

export type OneNoteSectionTarget = SyncSectionMeta;

export type OneNoteCreatePageRequest = {
  siteUrl: string;
  sectionPath: string;
  title: string;
  newTextBoxes?: OneNotePushRequest["newTextBoxes"];
  images?: OneNotePushImage[];
};

export type OneNoteCreatePageResult = OneNotePushResult & {
  pageId: string;
};

export type OneNoteDeletePageRequest = {
  expectedRevision?: string;
  siteUrl: string;
  sectionPath: string;
  pageId: string;
};

export type OneNoteDeletePageResult = {
  path: string;
  name: string;
  byteLength: number;
  eTag?: string;
};

/**
 * OneNote's main-process methods on `ext:onenote:<method>`, called with
 * `oneNoteApi.invoke(method, ...args)`. Sign-in progress arrives as the
 * `device-code` event (an `OneNoteSignInStatus`).
 */
export type OneNoteApi = {
  state: () => Promise<OneNoteState>;
  "save-config": (config: OneNoteConfig) => Promise<OneNoteState>;
  "sign-in": (resource: "read" | "write") => Promise<OneNoteState>;
  "cancel-sign-in": () => Promise<void>;
  "sign-out": () => Promise<OneNoteState>;
  discover: () => Promise<{ state: OneNoteState; errors: string[] }>;
  select: (ids: string[]) => Promise<OneNoteState>;
  "list-sections": () => Promise<SectionListResult>;
  /** With `force`, downloads even when the section's eTag is unchanged. */
  "download-section": (
    meta: SyncSectionMeta,
    options?: { force?: boolean },
  ) => Promise<SectionDownloadResult>;
  ack: (etags: Record<string, string>) => Promise<OneNoteState>;
  push: (request: OneNotePushRequest) => Promise<OneNotePushResult>;
  "create-page": (request: OneNoteCreatePageRequest) => Promise<OneNoteCreatePageResult>;
  "delete-page": (request: OneNoteDeletePageRequest) => Promise<OneNoteDeletePageResult>;
  /** Open in the OneNote app, or OneNote on the web when it isn't installed. */
  open: (target: OneNoteOpenTarget) => Promise<"app" | "web">;
  /** Publish a canvas image to a SharePoint section through the local publish service. */
  publish: (sectionPath: string, png: ArrayBuffer) => Promise<{ name: string; href: string }>;
};
