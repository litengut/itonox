export type MapStyleMode = "standard" | "hybrid" | "imagery";
export type MapAppearanceMode = "auto" | "light" | "dark";

export interface MapRingLabel {
  label: string;
  colorHex: string;
}

export interface MapNoteItem {
  id: string;
  title: string;
  locationText?: string;
  lat?: number;
  lng?: number;
  previewImage?: string;
  previewText?: string;
  accentHex?: string;
  /** Hex colors (`#rrggbb`) for the ring(s) around the circular preview. */
  ringColors?: string[];
  /** Human-readable labels & colors for the active ring property (shown in popover/list). */
  ringLabels?: MapRingLabel[];
}

export interface MapFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  cornerRadius?: number;
}

export type MapNativeEvent =
  | { type: "select"; noteId: string }
  | { type: "open"; noteId: string }
  | { type: "geocoded"; noteId: string; lat: number; lng: number };

export interface MapAvailability {
  available: boolean;
  reason?: string;
}

export type MapMainApi = {
  available: () => Promise<MapAvailability>;
  attach: () => Promise<MapAvailability>;
  "set-frame": (frame: MapFrame) => Promise<void>;
  "set-visible": (visible: boolean) => Promise<void>;
  "set-notes": (notes: MapNoteItem[]) => Promise<void>;
  "set-appearance": (mode: MapAppearanceMode) => Promise<void>;
  "set-map-type": (mode: MapStyleMode) => Promise<void>;
  "fit-all": () => Promise<void>;
  "focus-note": (noteId: string) => Promise<void>;
  destroy: () => Promise<void>;
};
