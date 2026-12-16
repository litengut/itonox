export type MapStyleMode = "standard" | "hybrid" | "imagery";
export type MapAppearanceMode = "auto" | "light" | "dark";

export interface MapNoteItem {
  id: string;
  title: string;
  locationText?: string;
  lat?: number;
  lng?: number;
  previewImage?: string;
  previewText?: string;
  accentHex?: string;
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
  setFrame: (frame: MapFrame) => Promise<void>;
  setVisible: (visible: boolean) => Promise<void>;
  setNotes: (notes: MapNoteItem[]) => Promise<void>;
  setAppearance: (mode: MapAppearanceMode) => Promise<void>;
  setMapType: (mode: MapStyleMode) => Promise<void>;
  fitAll: () => Promise<void>;
  focusNote: (noteId: string) => Promise<void>;
  destroy: () => Promise<void>;
};
