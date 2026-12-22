/** @jsxImportSource @solidjs/web */
import { Search } from "lucide";
import { Icon } from "@nox/ui/Icon";
import { Kbd } from "@nox/ui/Kbd";
import { useServices } from "@nox/core/extensions";

/**
 * Looks like the search field, but opens the command palette, where notes,
 * `#tags`, properties and commands are searched and queries saved.
 */
export function SearchBox() {
  const { commands, ui } = useServices();
  const key = () => commands.keyLabel("workbench.palette");

  return (
    <section class="search" aria-label="Search">
      <button
        type="button"
        class="search-field"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => {
          ui.setPaletteQuery("");
          ui.setPaletteOpen(true);
        }}
      >
        <Icon icon={Search} size={14} class="search-icon flex-none" />
        <span class="search-placeholder">Search notes, #tags, properties…</span>
        <Kbd class="search-kbd">{key()}</Kbd>
      </button>
    </section>
  );
}
