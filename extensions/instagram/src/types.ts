export type TranscriptionBackend =
  | "auto"
  | "mlx-whisper"
  | "whisper-cli"
  | "macos-speech"
  | "off";

export type WebSearchMode = "auto" | "always" | "off";

/**
 * Model selector string:
 * - `"off"` — disable this stage
 * - `"local:<ollamaModel>"` — run locally via Ollama (e.g. `"local:gemma4:e4b"`)
 * - `"cloud:<promptModel>"` — run via Nox's agent runner (Claude Code, Antigravity, or Codex)
 */
export type ModelChoice = string;

export type InstagramSettings = {
  /** Model for reading video keyframes / images (local Ollama or cloud). */
  visionModel: ModelChoice;
  /** Model for summarizing, extracting locations/products, and tagging. */
  analysisModel: ModelChoice;
  /** Cloud model with built-in web search for product & location lookup. */
  searchModel: ModelChoice;
  /** When to call the web search model: only when needed, always, or never. */
  searchMode: WebSearchMode;
  /** Local audio transcription backend on this machine. */
  transcription: TranscriptionBackend;
  /** Local Ollama API base URL. */
  ollamaUrl: string;
  /** Max new saves to import in a single sync run (0 = all). */
  maxItemsPerSync: number;
  /** Number of Reels to process in parallel (1–6). */
  concurrency: number;
  /** Collection id to sync, or "" for all saved posts. */
  selectedCollectionId: string;
};

export const defaultInstagramSettings: InstagramSettings = {
  visionModel: "local:gemma4:e4b",
  analysisModel: "local:gemma4:e4b",
  searchModel: "cloud:claude-sonnet-5-5",
  searchMode: "auto",
  transcription: "auto",
  ollamaUrl: "http://127.0.0.1:11434",
  maxItemsPerSync: 0,
  concurrency: 3,
  selectedCollectionId: "",
};

export type InstagramCollection = {
  id: string;
  name: string;
  count?: number;
};

export type InstagramNativeLocation = {
  name: string;
  address?: string;
  city?: string;
  lat?: number;
  lng?: number;
};

export type InstagramComment = {
  author: string;
  text: string;
  likes?: number;
};

export type InstagramSavedPost = {
  mediaId: string;
  shortcode: string;
  url: string;
  kind: "reel" | "p";
  mediaType: "video" | "image" | "carousel";
  caption: string;
  author: string;
  authorName?: string;
  takenAt?: number;
  savedAt?: number;
  collection?: string;
  videoUrl?: string;
  imageUrls: string[];
  nativeLocation?: InstagramNativeLocation;
  topComments?: InstagramComment[];
};

export type LocationType =
  | "restaurant"
  | "cafe"
  | "bar"
  | "activity"
  | "landmark"
  | "nature"
  | "shop"
  | "hotel"
  | "other";

export type AnalyzedLocation = {
  name: string;
  type?: LocationType;
  city?: string;
  country?: string;
  address?: string;
  lat?: number;
  lng?: number;
  mapsUrl: string;
  /** Short description of the place itself. */
  description?: string;
  /** What was said or shown in the Reel about this location. */
  reelNotes?: string;
  /** Preview image URL for the location note. */
  imageUrl?: string;
  notes?: string;
};

/** Stored on a dedicated Location note as `properties["instagram:location-meta"]`. */
export type InstagramLocationMeta = {
  name: string;
  type?: LocationType;
  coordinates?: string;
  lat?: number;
  lng?: number;
  address?: string;
  city?: string;
  country?: string;
  mapsUrl: string;
  imageUrl?: string;
};

export type AnalyzedProductLink = {
  label: string;
  url: string;
};

export type AnalyzedProduct = {
  name: string;
  brand?: string;
  category?: string;
  price?: string;
  description?: string;
  searchQuery?: string;
  links: AnalyzedProductLink[];
};

export type InstagramCategory =
  | "place"
  | "product"
  | "recipe"
  | "tutorial"
  | "inspiration"
  | "event"
  | "other";

export type InstagramAnalysis = {
  title: string;
  summary: string;
  category: InstagramCategory;
  keyPoints: string[];
  locations: AnalyzedLocation[];
  products: AnalyzedProduct[];
  tags: string[];
  needsWebSearch?: boolean;
};

export type InstagramNoteStatus =
  | "queued"
  | "processing"
  | "analyzed"
  | "failed"
  | "skipped";

export type InstagramUsage = {
  cloudInput: number;
  cloudOutput: number;
  localInput: number;
  localOutput: number;
  cloudCalls: number;
  /** Estimated API-equivalent USD cost (local Ollama calls = $0). */
  estimatedUsd: number;
};

/** Stored on the note as `properties["instagram:link"]` for deduplication & status. */
export type InstagramLink = {
  mediaId: string;
  shortcode: string;
  url: string;
  author: string;
  collection?: string;
  category?: string;
  location?: string;
  mapsUrl?: string;
  savedAt?: number;
  analyzedAt?: number;
  status: InstagramNoteStatus;
  error?: string;
  usage?: InstagramUsage;
};

export type AnalyzedInstagramItem = {
  post: InstagramSavedPost;
  analysis: InstagramAnalysis;
  transcript: string;
  markdown: string;
  link: InstagramLink;
  tags: string[];
};

export type LocalToolsStatus = {
  ffmpeg: boolean;
  whisperCli: boolean;
  uv: boolean;
  swift: boolean;
  ollamaReachable: boolean;
  ollamaModels: string[];
};

export type InstagramStatus = {
  connected: boolean;
  username?: string;
  userId?: string;
  settings: InstagramSettings;
  collections: InstagramCollection[];
  tools: LocalToolsStatus;
  lastSyncedAt?: number;
  lastError?: string;
};

export type InstagramProgressPhase =
  | "fetching"
  | "extracting"
  | "transcribing"
  | "vision"
  | "analyzing"
  | "searching"
  | "enriching"
  | "done";

export type InstagramProgressEvent = {
  noteId?: string;
  phase: InstagramProgressPhase;
  stepIndex: number;
  totalSteps: number;
  message: string;
  /** Live sub-action from the AI (e.g. web search query, reasoning snippet, streaming progress). */
  activity?: string;
  /** Recent AI actions/steps for this Reel (most recent last). */
  recentSteps?: string[];
  model?: string;
  framesCount?: number;
  commentsCount?: number;
  transcriptChars?: number;
  locationsFound?: number;
  productsFound?: number;
  usage?: InstagramUsage;
};

export type InstagramSyncResult = {
  items: AnalyzedInstagramItem[];
  skipped: number;
  failed: Array<{ shortcode: string; url: string; error: string }>;
  canceled?: boolean;
};

export type ResolvedInstagramMedia = {
  videoUrl?: string;
  imageUrl?: string;
  embedUrl: string;
  error?: string;
};

export type ExportedInstagramEntry = {
  url: string;
  shortcode: string;
  kind: "reel" | "p";
  author?: string;
  savedAt?: number;
};
