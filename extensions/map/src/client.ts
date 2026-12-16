import { extensionBridge } from "@itonox/core/extensions";
import type { MapMainApi, MapNativeEvent } from "./types";

export const mapApi = extensionBridge<MapMainApi>("map");

export function onMapEvent(listener: (event: MapNativeEvent) => void): () => void {
  return mapApi.on<MapNativeEvent>("event", listener);
}
