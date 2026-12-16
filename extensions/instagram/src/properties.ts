import { noteDateKey, type Note } from "@itonox/core/notes";
import {
  prop,
  type PropertyContribution,
  type PropertyValue,
} from "@itonox/core/properties";
import "./augment";
import type {
  InstagramLink,
  InstagramLocationMeta,
  InstagramNoteStatus,
} from "./types";

const validStatuses = new Set<InstagramNoteStatus>([
  "queued",
  "processing",
  "analyzed",
  "failed",
  "skipped",
]);

/** Read a note's Instagram status (prefers the user-editable `instagram:status` property). */
export function readInstagramStatus(note: Note): InstagramNoteStatus | undefined {
  const link = prop(note, "instagram:link");
  if (!link) return undefined;
  const stored = note.properties["instagram:status"];
  if (typeof stored === "string" && validStatuses.has(stored as InstagramNoteStatus)) {
    return stored as InstagramNoteStatus;
  }
  return link.status ?? (link.analyzedAt ? "analyzed" : "queued");
}

type ManagedProperty = {
  def: Extract<PropertyContribution, { read: unknown }>["property"];
  read: (link: InstagramLink) => PropertyValue | undefined;
};

const clean = (value: string | undefined) => value?.trim() || undefined;

const instagramProperties: ManagedProperty[] = [
  {
    def: {
      id: "instagram:author",
      key: "instagram-author",
      name: "Instagram author",
      type: { id: "text" },
      icon: "User",
    },
    read: (link) => (clean(link.author) ? `@${link.author.replace(/^@/, "")}` : undefined),
  },
  {
    def: {
      id: "instagram:collection",
      key: "instagram-collection",
      name: "Instagram collection",
      type: { id: "text" },
      icon: "Folder",
    },
    read: (link) => clean(link.collection),
  },
  {
    def: {
      id: "instagram:category",
      key: "instagram-category",
      name: "Instagram category",
      type: { id: "text" },
      icon: "Tag",
    },
    read: (link) => clean(link.category),
  },
  {
    def: {
      id: "instagram:location",
      key: "instagram-location",
      name: "Instagram location",
      type: { id: "text" },
      icon: "MapPin",
    },
    read: (link) => clean(link.location),
  },
  {
    def: {
      id: "instagram:maps-url",
      key: "instagram-maps",
      name: "Google Maps",
      type: { id: "url" },
      icon: "MapPin",
    },
    read: (link) => clean(link.mapsUrl),
  },
  {
    def: {
      id: "instagram:url",
      key: "instagram-url",
      name: "Instagram URL",
      type: { id: "url" },
      icon: "Link",
    },
    read: (link) => clean(link.url),
  },
  {
    def: {
      id: "instagram:saved-at",
      key: "instagram-saved",
      name: "Instagram saved",
      type: { id: "date" },
      icon: "Calendar",
    },
    read: (link) =>
      link.savedAt !== undefined ? noteDateKey(link.savedAt) : undefined,
  },
];

const linkOf = (note: Note) => prop(note, "instagram:link");
const locationMetaOf = (note: Note) => prop(note, "instagram:location-meta");

type LocationProperty = {
  def: Extract<PropertyContribution, { read: unknown }>["property"];
  read: (meta: InstagramLocationMeta) => PropertyValue | undefined;
};

const locationProperties: LocationProperty[] = [
  {
    def: {
      id: "instagram:coordinates",
      key: "coordinates",
      name: "Coordinates",
      type: { id: "text" },
      icon: "MapPin",
    },
    read: (meta) => clean(meta.coordinates),
  },
  {
    def: {
      id: "instagram:location-address",
      key: "location-address",
      name: "Address",
      type: { id: "text" },
      icon: "MapPin",
    },
    read: (meta) => clean(meta.address),
  },
  {
    def: {
      id: "instagram:location-city",
      key: "location-city",
      name: "City",
      type: { id: "text" },
      icon: "Globe",
    },
    read: (meta) =>
      clean([meta.city, meta.country].filter(Boolean).join(", ")),
  },
  {
    def: {
      id: "instagram:location-maps",
      key: "location-maps",
      name: "Location Google Maps",
      type: { id: "url" },
      icon: "Link",
    },
    read: (meta) => clean(meta.mapsUrl),
  },
];

export const instagramPropertyContributions: readonly PropertyContribution[] = [
  {
    property: {
      id: "instagram:status",
      key: "instagram-status",
      name: "Instagram status",
      type: {
        id: "select",
        options: [
          { id: "analyzed", name: "Processed", look: { color: "emerald-500" } },
          { id: "processing", name: "Processing", look: { color: "amber-500" } },
          { id: "queued", name: "Queued", look: { color: "gray-400" } },
          { id: "skipped", name: "Skipped", look: { color: "slate-400" } },
          { id: "failed", name: "Failed", look: { color: "red-500" } },
        ],
      },
      access: "editable",
      icon: "RefreshCw",
      showOnCard: true,
      hideWhenEmpty: true,
    },
    stored: true,
  },
  {
    property: {
      id: "instagram:processed",
      key: "instagram-processed",
      name: "Processed",
      type: { id: "checkbox" },
      icon: "Check",
      hideWhenEmpty: true,
    },
    read: (note: Note) => {
      const status = readInstagramStatus(note);
      return status === undefined ? undefined : status === "analyzed";
    },
  },
  ...instagramProperties.map(({ def, read }) => ({
    property: { ...def, hideWhenEmpty: true },
    read: (note: Note) => {
      const link = linkOf(note);
      return link ? read(link) : undefined;
    },
  })),
  ...locationProperties.map(({ def, read }) => ({
    property: { ...def, hideWhenEmpty: true },
    read: (note: Note) => {
      const meta = locationMetaOf(note);
      return meta ? read(meta) : undefined;
    },
  })),
];
