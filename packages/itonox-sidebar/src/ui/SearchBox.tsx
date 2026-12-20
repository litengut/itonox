/** @jsxImportSource @solidjs/web */
import { Search } from "lucide";
import { useApp } from "@itonox/core/context";
import { Icon } from "@itonox/ui/Icon";
import { Kbd } from "@itonox/ui/Kbd";

/**
 * Looks like the search field, but opens the command palette, where notes,
 * `#tags`, properties and commands are searched and queries saved.
 */
export function SearchBox() {
  const app = useApp();
  const key = () => app.commands.keyLabel("workbench.palette");

  return (
    <section class="search" aria-label="Search">
      <button
        type="button"
        class="search-field"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
        onClick={() => {
          app.setPaletteQuery("");
          app.setPaletteOpen(true);
        }}
      >
        <Icon icon={Search} size={14} class="search-icon flex-none" />
        <span class="search-placeholder">Search notes, #tags, properties…</span>
        <Kbd class="search-kbd">{key()}</Kbd>
      </button>
    </section>
  );
}
