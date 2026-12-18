// Runs before the app loads: apply the saved appearance and the last space's
// tint so the first frame has that space's ground color (styled in index.html).
try {
  const prefs = window.itonox?.loadPreferencesSync?.() ?? {};
  const root = document.documentElement;
  root.classList.toggle("dark", prefs.appearance !== "light");
  const tint = prefs.windowTint;
  if (tint && Number.isFinite(tint.h) && Number.isFinite(tint.c)) {
    root.style.setProperty("--space-h", String(tint.h));
    root.style.setProperty("--space-c", String(tint.c));
    if (Number.isFinite(tint.h2)) root.style.setProperty("--space-h2", String(tint.h2));
    if (Number.isFinite(tint.c2)) root.style.setProperty("--space-c2", String(tint.c2));
    if (Number.isFinite(tint.h3)) root.style.setProperty("--space-h3", String(tint.h3));
    if (Number.isFinite(tint.c3)) root.style.setProperty("--space-c3", String(tint.c3));
    if (Number.isFinite(tint.l)) root.style.setProperty("--space-l", String(tint.l));
    if (Number.isFinite(tint.angle)) root.style.setProperty("--win-angle", `${Math.round(tint.angle)}deg`);
    if (Number.isFinite(tint.grain)) root.style.setProperty("--grain-amount", String(tint.grain));
  }
} catch {}
