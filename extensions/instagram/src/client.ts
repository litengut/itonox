import { extensionBridge } from "@itonox/core/extensions";
import type {
  AnalyzedInstagramItem,
  InstagramCollection,
  InstagramProgressEvent,
  InstagramSettings,
  InstagramStatus,
  InstagramSyncResult,
  ResolvedInstagramMedia,
} from "./types";

export type InstagramApi = {
  status: () => Promise<InstagramStatus>;
  "save-settings": (partial: Partial<InstagramSettings>) => Promise<InstagramStatus>;
  connect: () => Promise<InstagramStatus>;
  "open-login-browser": () => Promise<{ opened: boolean }>;
  "connect-cookie": (rawCookie: string) => Promise<InstagramStatus>;
  disconnect: () => Promise<InstagramStatus>;
  collections: () => Promise<InstagramCollection[]>;
  cancel: () => Promise<{ canceled: boolean }>;
  "resolve-media": (url: string) => Promise<ResolvedInstagramMedia>;
  sync: (payload: {
    existingShortcodes: string[];
    vocabulary: string[];
    collectionId?: string;
  }) => Promise<InstagramSyncResult>;
  "import-url": (url: string, vocabulary: string[]) => Promise<AnalyzedInstagramItem>;
  "import-export-file": (payload: {
    existingShortcodes: string[];
    vocabulary: string[];
  }) => Promise<InstagramSyncResult>;
};

export const instagramApi = extensionBridge<InstagramApi>("instagram");

export function onInstagramProgress(
  listener: (event: InstagramProgressEvent) => void,
): () => void {
  return instagramApi.on<InstagramProgressEvent>("progress", (payload) => {
    if (payload && typeof payload === "object") {
      listener(payload);
    }
  });
}
