/** @jsxImportSource @solidjs/web */
import { Network } from "lucide";
import { defineCommand } from "@itonox/core/commands";
import { defineExtension, points } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import { Backlinks } from "./ui/Backlinks";
import { GraphPage } from "./ui/GraphPage";

export const graphPageId = "graph";

export const graphExtension = defineExtension({
  id: "graph",
  name: "Graph",
  description:
    "A graph of your notes and the [[links]] between them, and a Backlinks panel under each Markdown note.",
  activate(ext) {
    const { services } = ext;

    ext.contribute(points.pages, {
      id: graphPageId,
      title: () => "Graph",
      icon: Network,
      view: (props) => <GraphPage active={props.active} />,
      singleton: true,
    });

    ext.contribute(
      points.commands,
      defineCommand({
        id: "graph.open",
        category: "Navigation",
        title: "Open Graph",
        icon: Network,
        run: () => {
          services.spaces.open({ type: "page", id: graphPageId }, { keep: true });
        },
      }),
    );

    ext.contribute(points.keybindings, {
      key: "Mod+Alt+G",
      command: "graph.open",
    });

    ext.contribute(points.noteFooters, (props) =>
      isKind(props.note, "markdown") ? <Backlinks note={props.note} /> : null,
    );
  },
});
