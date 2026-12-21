import type { InstagramLink, InstagramLocationMeta, LocationType } from "./types";

declare module "@nox/core/properties/types" {
  interface PropertyTypes {
    "instagram:link": InstagramLink;
    "instagram:location-meta": InstagramLocationMeta;
    "instagram:location-type": LocationType;
  }
}

declare module "@nox/core/commands/types" {
  interface ContextKeys {
    /** The open note is an imported Instagram save. */
    instagramLinked: boolean;
  }
}
