import { extensionBridge } from "@itonox/core/extensions";
import type {
  InstagramCollection,
  InstagramItemReadyEvent,
  InstagramProgressEvent,
  InstagramQueueState,
  InstagramSettings,
  InstagramStatus,
  ResolvedInstagramMedia,
} from "./types";

export type InstagramApi = {
  status: () => Promise<InstagramStatus>;
  "queue-status": () => Promise<InstagramQueueState>;
  "save-settings": (partial: Partial<InstagramSettings>) => Promise<InstagramStatus>;
  connect: () => Promise<InstagramStatus>;
  "open-login-browser": () => Promise<{ opened: boolean }>;
  "connect-cookie": (rawCookie: string) => Promise<InstagramStatus>;
  disconnect: () => Promise<InstagramStatus>;
  collections: () => Promise<InstagramCollection[]>;
  cancel: () => Promise<{ canceled: boolean }>;
  "queue-pause": () => Promise<InstagramQueueState>;
  "queue-resume": () => Promise<InstagramQueueState>;
  "queue-retry-failed": (queueId?: string) => Promise<InstagramQueueState>;
  "queue-clear-done": () => Promise<InstagramQueueState>;
  "queue-remove": (queueId: string) => Promise<InstagramQueueState>;
  "resolve-media": (url: string) => Promise<ResolvedInstagramMedia>;
  sync: (payload: {
    existingShortcodes: string[];
    vocabulary: string[];
    collectionId?: string;
  }) => Promise<{ added: number; skipped: number; queue: InstagramQueueState }>;
  "import-url": (
    url: string,
    vocabulary: string[],
    targetNoteId?: string,
  ) => Promise<{ added: number; queue: InstagramQueueState }>;
  "import-export-file": (payload: {
    existingShortcodes: string[];
    vocabulary: string[];
  }) => Promise<{
    added: number;
    skipped: number;
    canceled?: boolean;
    queue: InstagramQueueState;
  }>;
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

export function onInstagramQueue(
  listener: (state: InstagramQueueState) => void,
): () => void {
  return instagramApi.on<InstagramQueueState>("queue", (payload) => {
    if (payload && typeof payload === "object") {
      listener(payload);
    }
  });
}

export function onInstagramItemReady(
  listener: (event: InstagramItemReadyEvent) => void,
): () => void {
  return instagramApi.on<InstagramItemReadyEvent>("item-ready", (payload) => {
    if (payload && typeof payload === "object") {
      listener(payload);
    }
  });
}
