import { extensionBridge } from "@itonox/core/extensions";
import type {
  AnalyzedInstagramItem,
  ExportedInstagramEntry,
  InstagramCollection,
  InstagramProgressEvent,
  InstagramSavedPost,
  InstagramSettings,
  InstagramStatus,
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
  "fetch-saves": (payload: {
    existingShortcodes: string[];
    collectionId?: string;
  }) => Promise<{ fetched: number; skipped: number }>;
  "fetch-url": (url: string) => Promise<InstagramSavedPost>;
  "pick-export-file": () => Promise<{
    entries: ExportedInstagramEntry[];
    canceled?: boolean;
  }>;
  "analyze-post": (payload: {
    noteId?: string;
    url: string;
    post?: InstagramSavedPost;
    vocabulary: string[];
  }) => Promise<AnalyzedInstagramItem>;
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

export function onPostsFetched(
  listener: (posts: InstagramSavedPost[]) => void,
): () => void {
  return instagramApi.on<InstagramSavedPost[]>("posts-fetched", (payload) => {
    if (Array.isArray(payload)) {
      listener(payload);
    }
  });
}
