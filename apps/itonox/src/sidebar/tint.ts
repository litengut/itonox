import { spaceThemes, type SpaceTheme } from "../app/spaces";

/** Set the window's tint (`--space-h`/`--space-c`, see styles/zen.css). */
export function setWindowTint(tint: { h: number; c: number }) {
  const style = document.documentElement.style;
  style.setProperty("--space-h", String(Math.round(tint.h * 100) / 100));
  style.setProperty("--space-c", String(Math.round(tint.c * 10000) / 10000));
}

export function themeTint(theme: SpaceTheme) {
  return spaceThemes[theme];
}
