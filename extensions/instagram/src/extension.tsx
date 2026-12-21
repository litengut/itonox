/** @jsxImportSource @solidjs/web */
import { activeNoteOf, defineExtension, points } from "@nox/core/extensions";
import { defineCommand } from "@nox/core/commands";
import { prop, type PropertyValues } from "@nox/core/properties";
import { Bookmark, Link, RefreshCw, Sparkles } from "lucide";
import { createEffect, lazy } from "solid-js";
import { markdownPoints } from "@nox/workspace/markdownEmbeds";
import "./augment";
import { instagramEmbed } from "./embed";
import {
  instagramPropertyContributions,
  readInstagramStatus,
  readLocationType,
} from "./properties";
import { createInstagramState } from "./state";

const InstagramSettingsSection = lazy(
  () => import("./ui/InstagramSettingsSection"),
  { export: "InstagramSettingsSection" },
);

export const instagramExtension = defineExtension({
  id: "instagram",
  name: "Instagram saves",
  description:
    "Pull saved Instagram Reels and posts, analyze them with local or cloud AI, extract locations & products, and create tagged notes.",
  always(ext) {
    ext.contribute(markdownPoints.embeds, instagramEmbed);
  },
  activate(ext) {
    const { services } = ext;
    const state = createInstagramState(services);

    // Backfill `no-ai-index: true` and `instagram:status` on all existing Instagram notes.
    createEffect(
      () =>
        services.notes
          .all()
          .filter((note) => {
            const link = prop(note, "instagram:link");
            if (!link) return false;
            return (
              note.properties["no-ai-index"] !== true ||
              !link.status ||
              typeof note.properties["instagram:status"] !== "string"
            );
          })
          .map((note) => note.id),
      (missingIds) => {
        for (const id of missingIds) {
          services.notes.update(
            id,
            (current) => {
              const link = prop(current, "instagram:link");
              const status = readInstagramStatus(current) ?? "queued";
              const properties: PropertyValues = {
                ...current.properties,
                "no-ai-index": true,
                "instagram:status": status,
                ...(link ? { "instagram:link": { ...link, status } } : {}),
              };
              delete properties["ai-fingerprint"];
              delete properties["ai-suggested"];
              return { ...current, properties };
            },
            "sync",
          );
        }
      },
    );

    // Backfill `instagram:location-type` on all existing Location notes.
    createEffect(
      () =>
        services.notes
          .all()
          .filter((note) => {
            const meta = prop(note, "instagram:location-meta");
            if (!meta) return false;
            return (
              typeof note.properties["instagram:location-type"] !== "string" ||
              !meta.type
            );
          })
          .map((note) => note.id),
      (missingLocationIds) => {
        for (const id of missingLocationIds) {
          services.notes.update(
            id,
            (current) => {
              const meta = prop(current, "instagram:location-meta");
              if (!meta) return current;
              const locationType = readLocationType(current) ?? "other";
              return {
                ...current,
                properties: {
                  ...current.properties,
                  "instagram:location-type": locationType,
                  "instagram:location-meta": { ...meta, type: locationType },
                },
              };
            },
            "sync",
          );
        }
      },
    );

    // Every Instagram save and every location it produced carries the `instagram` tag.
    createEffect(
      () =>
        services.notes
          .all()
          .filter(
            (note) =>
              (prop(note, "instagram:link") || prop(note, "instagram:location-meta")) &&
              !prop(note, "tags")?.includes("instagram"),
          )
          .map((note) => note.id),
      (untaggedIds) => {
        for (const id of untaggedIds) {
          services.notes.update(
            id,
            (current) => ({
              ...current,
              properties: {
                ...current.properties,
                tags: [...new Set([...(prop(current, "tags") ?? []), "instagram"])],
              },
            }),
            "sync",
          );
        }
      },
    );

    ext.contribute(points.contextKeys, {
      key: "instagramLinked",
      value: () => {
        const note = activeNoteOf(services);
        return Boolean(note && prop(note, "instagram:link"));
      },
    });

    for (const contribution of instagramPropertyContributions) {
      ext.contribute(points.properties, contribution);
    }

    ext.contribute(
      points.commands,
      defineCommand({
        id: "instagram.sync",
        category: "Settings and sync",
        title: "Sync Instagram saves",
        icon: RefreshCw,
        run: () => void state.sync(),
      }),
    );

    ext.contribute(
      points.commands,
      defineCommand({
        id: "instagram.importUrl",
        category: "Settings and sync",
        title: "Import Instagram Reel or post by URL",
        icon: Link,
        run: () => state.promptImportUrl(),
      }),
    );

    ext.contribute(
      points.commands,
      defineCommand({
        id: "instagram.reanalyze",
        category: "Settings and sync",
        title: "Re-analyze Instagram save with AI",
        icon: Sparkles,
        when: "instagramLinked",
        run: () => {
          const note = activeNoteOf(services);
          if (note) void state.reanalyzeNote(note.id);
        },
      }),
    );

    ext.contribute(
      points.commands,
      defineCommand({
        id: "instagram.skip",
        category: "Settings and sync",
        title: "Skip Instagram save",
        icon: Bookmark,
        when: "instagramLinked",
        run: () => {
          const note = activeNoteOf(services);
          if (note) state.skipNote(note.id);
        },
      }),
    );

    ext.contribute(
      points.commands,
      defineCommand({
        id: "instagram.settings",
        category: "Settings and sync",
        title: "Instagram saves settings",
        icon: Bookmark,
        run: () => services.ui.openSettings("instagram"),
      }),
    );

    ext.contribute(points.settingsSections, {
      id: "instagram",
      label: "Instagram saves",
      hint: "AI import & models",
      description:
        "Pull saved Instagram posts, choose local/cloud AI models, and turn saves into tagged notes.",
      icon: Bookmark,
      order: 650,
      component: () => <InstagramSettingsSection state={state} />,
    });

    return () => state.dispose();
  },
});
