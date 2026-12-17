import type { InstagramLink, InstagramLocationMeta, LocationType } from "./types";

declare module "@itonox/core/properties/types" {
  interface PropertyTypes {
    "instagram:link": InstagramLink;
    "instagram:location-meta": InstagramLocationMeta;
    "instagram:location-type": LocationType;
  }
}

declare module "@itonox/core/commands/types" {
  interface ContextKeys {
    /** The open note is an imported Instagram save. */
    instagramLinked: boolean;
  }
}
