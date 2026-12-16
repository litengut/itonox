/** @jsxImportSource @solidjs/web */
import { MapPin } from "lucide";
import { defineCommand } from "@itonox/core/commands";
import { defineExtension, points } from "@itonox/core/extensions";
import { MapPage } from "./ui/MapPage";

export const mapPageId = "map";

export const mapExtension = defineExtension({
  id: "map",
  name: "Notes Map",
  description:
    "Display notes with a location property as circles on an embedded Apple Map, showing their preview property.",
  activate(ext) {
    const { services } = ext;

    ext.contribute(points.pages, {
      id: mapPageId,
      title: () => "Map",
      icon: MapPin,
      view: (props) => <MapPage active={props.active} />,
      singleton: true,
    });

    ext.contribute(
      points.commands,
      defineCommand({
        id: "map.open",
        category: "Navigation",
        title: "Open Map",
        icon: MapPin,
        run: () => {
          services.spaces.open({ type: "page", id: mapPageId }, { keep: true });
        },
      }),
    );

    ext.contribute(points.keybindings, {
      key: "Mod+Shift+M",
      command: "map.open",
    });
  },
});
