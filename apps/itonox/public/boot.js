// Runs before the app loads: apply the saved appearance and the last space's
// tint so the first frame is that gradient (styled in index.html).
try {
  const prefs = window.itonox?.loadPreferencesSync?.() ?? {};
  const root = document.documentElement;
  root.classList.toggle("dark", prefs.appearance !== "light");
  const tint = prefs.windowTint;
  if (tint && Number.isFinite(tint.h) && Number.isFinite(tint.c)) {
    root.style.setProperty("--space-h", String(tint.h));
    root.style.setProperty("--space-c", String(tint.c));
  }
} catch {}
