import { z } from "zod";
import { defineCommand, type CommandContext } from "@itonox/core/commands";
import type { Services } from "@itonox/core/extensions";
import type { AgentTurn } from "@itonox/agent/augment";
import { itonox } from "@itonox/core/bridge";
import { cleanTitle } from "@itonox/agent/aiIndex";
import { readTags } from "@itonox/query/tags";
import {
  assembleNote,
  isKind,
  newNoteId,
  noteTitle,
  type NoteOf,
} from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { insertInteractiveEmbed } from "./renderer/embed";
import { compileSource, readDiagnostics } from "./renderer/runtime";
import { trustSource } from "./renderer/trust";
import { readSyncedState } from "./syncedState";

const noteId = z
  .string()
  .optional()
  .describe("Note ID. Omit for the open note.");

const propertyScalar = z.union([z.string(), z.number(), z.boolean()]);
const propertyValues = z
  .record(
    z.string().max(80),
    z.union([propertyScalar, z.array(propertyScalar).max(200)]),
  )
  .optional()
  .describe(
    'Initial property values by property ID or key, e.g. { "tags": ["research"], "status": "Draft" }.',
  );

type AppNote = ReturnType<AgentTurn["note"]>;

/** The assistant's turn context; these commands are for the assistant only. */
function agentTurn(ctx: CommandContext): AgentTurn {
  if (ctx.source !== "agent") throw new Error("Only the assistant can run this command.");
  return ctx;
}

function interactiveNote(note: AppNote): NoteOf<"interactive"> {
  if (!isKind(note, "interactive"))
    throw new Error(
      `That note is a ${String(note.properties.kind)} note, not an interactive note.`,
    );
  return note;
}

function setAssets(
  services: Pick<Services, "notes">,
  id: string,
  assets: string[],
) {
  services.notes.update(
    id,
    (item) => (isKind(item, "interactive") ? { ...item, assets } : item),
    "agent",
  );
}

/** Agent-callable commands for reading, writing and embedding interactive notes. */
export function interactiveCommands(
  services: Pick<Services, "notes" | "spaces">,
) {
  return [
    defineCommand({
      id: "interactive.interactive_docs",
      title: "interactive docs",
      palette: false,
      agent: {
        name: "interactive_docs",
        label: "Read Nox documentation",
        detail: ["query", "topic"],
        description:
          "Read Nox feature guides and UI SDK docs. Use query to search the Nox handbook, then topic to read a page. Topic 'help' lists features, 'itonox' covers the interactive SDK, 'property-previews' covers preview and commit, and 'llms' covers @ui-sdk/solid. Component names such as 'slider' open SDK pages. Omit both inputs to list all topics.",
      },
      args: z.object({
        topic: z.string().max(80).optional(),
        query: z.string().trim().min(1).max(160).optional(),
      }),
      run: ({ topic, query }) => itonox.interactive.docs(topic, query),
    }),
    defineCommand({
      id: "interactive.create_interactive_note",
      title: "create interactive note",
      palette: false,
      agent: {
        name: "create_interactive_note",
        label: "Created interactive note",
        detail: ["title"],
        description:
          "Create an interactive note from Solid 2 JSX source. Compiles first and returns any compile error without creating the note. Opens the note unless open is false. Returns its ID.",
      },
      args: z.object({
        title: z.string().min(1).max(80),
        source: z.string().min(1).max(120000),
        properties: propertyValues,
        permissions: z
          .array(z.enum(["notes:write"]))
          .max(4)
          .optional(),
        description: z.string().max(300).optional(),
        open: z.boolean().optional(),
      }),
      run: async (
        { title, source, properties, permissions, description, open = true },
        ctx,
      ) => {
        const { touch, withProperties } = agentTurn(ctx);
        const id = newNoteId();
        const compiled = await compileSource(id, source);
        if ("error" in compiled) {
          return {
            created: false,
            error: compiled.error,
            line: compiled.line,
            column: compiled.column,
          };
        }
        const now = Date.now();
        const resolvedTitle = cleanTitle(title) || "Untitled interactive note";
        const created = assembleNote(
          id,
          {
            title: resolvedTitle,
            kind: "interactive",
            created: now,
            modified: now,
            ...(permissions?.length && { "interactive:permissions": permissions }),
            ...(description?.trim() && { description: description.trim() }),
          },
          { source, meta: {} },
        );
        const withProps = withProperties(created, properties);
        trustSource(id, source, permissions?.length ? permissions : undefined);
        services.notes.commit([withProps, ...services.notes.latest()], "agent");
        touch(id);
        if (open) services.spaces.open({ type: "note", id }, { keep: true });
        return { id, title: noteTitle(created), opened: open };
      },
    }),
    defineCommand({
      id: "interactive.edit_interactive_note",
      title: "edit interactive note",
      palette: false,
      agent: {
        name: "edit_interactive_note",
        label: "Edited interactive note",
        description:
          "Edit an interactive note. Use find and replace for an exact match (unique unless all is true), or source for a full rewrite. Omit permissions to preserve them. An empty array revokes them. Compile errors return updated=false without saving.",
      },
      args: z.object({
        noteId,
        find: z.string().min(1).max(30000).optional(),
        replace: z.string().max(30000).optional(),
        all: z.boolean().optional(),
        source: z.string().min(1).max(120000).optional(),
        permissions: z
          .array(z.enum(["notes:write"]))
          .max(4)
          .optional(),
        description: z.string().max(300).optional(),
      }),
      run: async (
        { noteId, find, replace, all, source, permissions, description },
        ctx,
      ) => {
        const note = interactiveNote(agentTurn(ctx).note(noteId));
        const current = note.source;
        let nextSource = current;
        if (source !== undefined) {
          nextSource = source;
        } else if (find !== undefined) {
          if (replace === undefined)
            throw new Error("Pass replace when using find.");
          const parts = current.split(find);
          if (parts.length === 1)
            throw new Error("The text in find was not found in index.jsx.");
          if (parts.length > 2 && !all)
            throw new Error(
              "The text in find matched more than once. Include more context or pass all: true.",
            );
          nextSource = all
            ? parts.join(replace)
            : current.replace(find, replace);
        }
        if (nextSource !== current) {
          const compiled = await compileSource(note.id, nextSource);
          if ("error" in compiled) {
            return {
              updated: false,
              error: compiled.error,
              line: compiled.line,
              column: compiled.column,
            };
          }
        }
        const nextPermissions =
          permissions !== undefined
            ? permissions.length
              ? permissions
              : undefined
            : prop(note, "interactive:permissions");
        if (nextSource !== current || permissions !== undefined) {
          trustSource(note.id, nextSource, nextPermissions);
        }
        services.notes.update(
          note.id,
          (item) => {
            if (!isKind(item, "interactive")) return item;
            let next: NoteOf<"interactive"> = { ...item, source: nextSource };
            if (permissions !== undefined) {
              next = withProp(
                next,
                "interactive:permissions",
                permissions.length ? permissions : undefined,
              );
            }
            if (description !== undefined) {
              const trimmed = description.trim();
              next = withProp(next, "description", trimmed || undefined);
            }
            return next;
          },
          "agent",
        );
        return { updated: true, id: note.id, title: noteTitle(note) };
      },
    }),
    defineCommand({
      id: "interactive.read_interactive_note",
      title: "read interactive note",
      palette: false,
      agent: {
        name: "read_interactive_note",
        label: "Read interactive note",
        description:
          "Read an interactive note's JSX source, metadata, permissions, assets, synced state, and the latest compile/runtime errors and console logs.",
      },
      args: z.object({ noteId }),
      run: ({ noteId }, ctx) => {
        const note = interactiveNote(agentTurn(ctx).note(noteId));
        const perms = prop(note, "interactive:permissions");
        const rawDesc = note.properties.description;
        const desc = typeof rawDesc === "string" && rawDesc ? rawDesc : undefined;
        return {
          id: note.id,
          title: noteTitle(note),
          tags: readTags(note),
          source: note.source,
          meta: {
            ...note.meta,
            ...(perms?.length && { permissions: perms }),
            ...(desc && { description: desc }),
          },
          assets: note.assets ?? [],
          state: readSyncedState(note),
          diagnostics: readDiagnostics(note.id),
        };
      },
    }),
    defineCommand({
      id: "interactive.write_interactive_asset",
      title: "write interactive asset",
      palette: false,
      agent: {
        name: "write_interactive_asset",
        label: "Saved asset",
        detail: ["name"],
        description:
          "Write a file into an interactive note's assets/ folder (accessible in the component via itonox.asset(name)). Use encoding 'base64' for images/binary files or 'utf8' for SVG/JSON/text.",
      },
      args: z.object({
        noteId,
        name: z.string().min(1).max(120),
        content: z.string().max(4_000_000),
        encoding: z.enum(["utf8", "base64"]).optional(),
      }),
      run: async (
        { noteId, name, content, encoding = "utf8" },
        ctx,
      ) => {
        const note = interactiveNote(agentTurn(ctx).note(noteId));
        let data: Uint8Array;
        if (encoding === "base64") {
          const binary = atob(content);
          data = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++)
            data[i] = binary.charCodeAt(i);
        } else {
          data = new TextEncoder().encode(content);
        }
        const assets = await itonox.interactive.writeAsset(note.id, name, data);
        setAssets(services, note.id, assets);
        return { written: name, assets };
      },
    }),
    defineCommand({
      id: "interactive.remove_interactive_asset",
      title: "remove interactive asset",
      palette: false,
      agent: {
        name: "remove_interactive_asset",
        label: "Removed asset",
        detail: ["name"],
        description:
          "Remove a file from an interactive note's assets/ folder.",
      },
      args: z.object({
        noteId,
        name: z.string().min(1).max(120),
      }),
      run: async ({ noteId, name }, ctx) => {
        const note = interactiveNote(agentTurn(ctx).note(noteId));
        const assets = await itonox.interactive.removeAsset(note.id, name);
        setAssets(services, note.id, assets);
        return { removed: name, assets };
      },
    }),
    defineCommand({
      id: "interactive.embed_interactive_note",
      title: "embed interactive note",
      palette: false,
      agent: {
        name: "embed_interactive_note",
        label: "Embedded interactive note",
        description:
          "Embed an interactive note on a canvas as an interactive Excalidraw embeddable element. Omit canvasNoteId to embed on the open canvas. Omit x and y to place beside existing elements.",
      },
      args: z.object({
        interactiveNoteId: z.string().min(1),
        canvasNoteId: z
          .string()
          .optional()
          .describe("Target canvas note ID. Omit for the open canvas."),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().positive().optional(),
        height: z.number().positive().optional(),
      }),
      run: async (
        { interactiveNoteId, canvasNoteId, x, y, width, height },
        ctx,
      ) => {
        const { note: noteOf, canvas } = agentTurn(ctx);
        const interactive = interactiveNote(noteOf(interactiveNoteId));
        const target = noteOf(canvasNoteId);
        if (!isKind(target, "canvas"))
          throw new Error("The target note is not a canvas.");
        const element = insertInteractiveEmbed(
          await canvas(target.id),
          interactive.id,
          {
            x,
            y,
            width,
            height,
          },
        );
        return {
          elementId: element.id,
          canvasNoteId: target.id,
          interactiveNoteId: interactive.id,
          title: noteTitle(interactive),
        };
      },
    }),
  ];
}
