import type { OneNoteOpenTarget } from "./links";
export type OneNoteLink = {
  siteUrl: string;
  notebookId: string;
  notebookName: string;
  sectionPath: string;
  sectionName: string;
  groupPath: string[];
  pageId: string;
  revision: string;
  baselineText: Record<string, string>;
  lastSyncedAt?: number;
  conflictOf?: string;
  conflictSummary?: string;
};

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
};

export type SectionListResult = {
  sections: SyncSectionMeta[];
  errors: string[];
};

export type SectionDownloadResult =
  | { status: "unchanged" }
  | { status: "downloaded"; section: DownloadedSection };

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

export type OneNoteSectionTarget = {
  siteUrl: string;
  notebookId: string;
  notebookName: string;
  sectionPath: string;
  sectionName: string;
  groupPath: string[];
};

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

export interface OneNoteBridge {
  getState: () => Promise<OneNoteState>;
  saveConfig: (config: OneNoteConfig) => Promise<OneNoteState>;
  signIn: (resource: "read" | "write") => Promise<OneNoteState>;
  cancelSignIn: () => void;
  signOut: () => Promise<OneNoteState>;
  discoverNotebooks: () => Promise<{ state: OneNoteState; errors: string[] }>;
  selectNotebooks: (ids: string[]) => Promise<OneNoteState>;
  listSyncSections: () => Promise<SectionListResult>;
  /** With `force`, downloads even when the section's eTag is unchanged. */
  downloadSection: (
    meta: SyncSectionMeta,
    options?: { force?: boolean },
  ) => Promise<SectionDownloadResult>;
  ackSections: (etags: Record<string, string>) => Promise<OneNoteState>;
  pushSection: (request: OneNotePushRequest) => Promise<OneNotePushResult>;
  createPage: (
    request: OneNoteCreatePageRequest,
  ) => Promise<OneNoteCreatePageResult>;
  deletePage: (
    request: OneNoteDeletePageRequest,
  ) => Promise<OneNoteDeletePageResult>;
  onDeviceCode: (
    listener: (status: OneNoteSignInStatus) => void,
  ) => () => void;
  /** Open in the OneNote app, or OneNote on the web when it isn't installed. */
  open: (target: OneNoteOpenTarget) => Promise<"app" | "web">;
}
