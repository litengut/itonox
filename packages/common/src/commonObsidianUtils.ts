import type { EditorInterface, StylesPanelMode } from "./editorInterface";

//zsviczian, my dirty little secrets. These are hacks I am not proud of...
export type ObsidianDeviceType = {
  isDesktop: boolean;
  isPhone: boolean;
  isTablet: boolean;
  isMobile: boolean;
  isLinux: boolean;
  isMacOS: boolean;
  isWindows: boolean;
  isIOS: boolean;
  isAndroid: boolean;
};

let ObsidianDevice: ObsidianDeviceType | null = null;

//zsviczian, my dirty little secrets. These are hacks I am not proud of...
export let hostPlugin: any = null;

const defaultHighlightColor = (opacity: number) => `rgba(0,118,255,${opacity})`;

const browserHostPlugin = {
  activeExcalidrawView: null,
  excalidrawConfig: {
    areaLimit: 16777216,
    widthHeightLimit: 32767,
  },
  settings: {
    desktopUIMode: "tray",
    disableContextMenu: false,
    disableDoubleClickTextEditing: false,
    panWithRightMouseButton: false,
    penModeCrosshairVisible: true,
    penModeDoubleTapEraser: false,
    penModeSingleFingerPanning: false,
    phoneUIMode: "mobile",
    syncElementLinkWithText: true,
    tabletUIMode: "compact",
  },
  attachInlineLinkSuggester: () => ({
    close: () => {},
    isBlockingKeys: () => false,
  }),
  getHighlightColor: (_sceneBgColor: string, opacity: number = 1) =>
    defaultHighlightColor(opacity),
  getLabel: (key: string) => key,
  getPreferredUIMode: () => "tray",
  loadFontFromFile: async () => undefined,
  runAction: () => {},
};

const getObsidianPlugin = () =>
  (globalThis as any).app?.plugins?.plugins?.["obsidian-excalidraw-plugin"] ??
  null;

export function destroyObsidianUtils() {
  hostPlugin = null;
}

export function initializeObsidianUtils() {
  hostPlugin = getObsidianPlugin();
}

export function getHostPlugin() {
  if (!hostPlugin) {
    initializeObsidianUtils();
  }
  return hostPlugin ?? browserHostPlugin;
}

export const getObsidianDeviceInfo = () => {
  if (ObsidianDevice) {
    return ObsidianDevice;
  }
  const obsidianPlugin = getObsidianPlugin();
  if (!obsidianPlugin) {
    return null;
  }
  return (ObsidianDevice = {
    ...(obsidianPlugin.getObsidianDevice() as ObsidianDeviceType),
  });
};

export const getDesktopUIMode = () => {
  const obsidianPlugin = getObsidianPlugin();
  if (!obsidianPlugin) {
    return "tray";
  }

  const desktopUIMode = obsidianPlugin.getPreferredUIMode();
  return ["tray", "full", "compact", "mobile"].includes(desktopUIMode)
    ? desktopUIMode
    : "tray";
};

export const getPreferredUIMode = (
  formFactor: EditorInterface["formFactor"],
): StylesPanelMode => {
  if (formFactor === "phone") {
    return getHostPlugin().settings.phoneUIMode;
  }

  if (formFactor === "tablet") {
    return getHostPlugin().settings.tabletUIMode;
  }

  return getHostPlugin().settings.desktopUIMode;
};

export function getAreaLimit() {
  return getHostPlugin().excalidrawConfig?.areaLimit ?? 16777216;
}

export function getWidthHeightLimit() {
  return getHostPlugin().excalidrawConfig?.widthHeightLimit ?? 32767;
}

export function getHighlightColor(
  sceneBgColor: string,
  opacity: number = 1,
): string {
  return (
    getHostPlugin().getHighlightColor?.(sceneBgColor, opacity) ??
    defaultHighlightColor(opacity)
  );
}
