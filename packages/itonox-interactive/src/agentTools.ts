import { z } from "zod";
import {
  defineAgentTool,
  type AgentToolContext,
  type ExtensionApp,
} from "@itonox/core/extensions";
import { itonox } from "@itonox/core/bridge";
import { cleanTitle, newNote } from "@itonox/notes";
import { readTags } from "@itonox/properties/model";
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

type AppNote = ReturnType<AgentToolContext["note"]>;

function interactiveNote(note: AppNote) {
  if (note.kind !== "interactive" || !note.interactive)
    throw new Error(
      `That note is a ${note.kind} note, not an interactive note.`,
    );
  return note;
}

function setAssets(app: ExtensionApp, id: string, assets: string[]) {
  app.updateNote(id, (item) =>
    item.interactive
      ? {
          ...item,
          updated: Date.now(),
          interactive: { ...item.interactive, assets },
        }
      : item,
  );
}

/** Agent tools for reading, writing and embedding interactive notes. */
export function interactiveAgentTools() {
  return [
    defineAgentTool({
      name: "interactive_docs",
      label: "Read Nox documentation",
      detail: ["query", "topic"],
      description:
        "Read Nox feature guides and UI SDK docs. Use query to search the Nox handbook, then topic to read a page. Topic 'help' lists features, 'itonox' covers the interactive SDK, 'property-previews' covers preview and commit, and 'llms' covers @ui-sdk/solid. Component names such as 'slider' open SDK pages. Omit both inputs to list all topics.",
      inputSchema: {
        topic: z.string().max(80).optional(),
        query: z.string().trim().min(1).max(160).optional(),
      },
      run: ({ topic, query }) => itonox.interactive.docs(topic, query),
    }),
    defineAgentTool({
      name: "create_interactive_note",
      label: "Created interactive note",
      detail: ["title"],
      description:
        "Create an interactive note from Solid 2 JSX source. Compiles first and returns any compile error without creating the note. Opens the note unless open is false. Returns its ID.",
      inputSchema: {
        title: z.string().min(1).max(80),
        source: z.string().min(1).max(120000),
        properties: propertyValues,
        permissions: z
          .array(z.enum(["notes:write"]))
          .max(4)
          .optional(),
        description: z.string().max(300).optional(),
        open: z.boolean().optional(),
      },
      run: async (
        { title, source, properties, permissions, description, open = true },
        { app, touch, withProperties },
      ) => {
        const created = newNote(
          "interactive",
          cleanTitle(title) || "Untitled interactive note",
        );
        const compiled = await compileSource(created.id, source);
        if ("error" in compiled) {
          return {
            created: false,
            error: compiled.error,
            line: compiled.line,
            column: compiled.column,
          };
        }
        created.interactive = {
          source,
          meta: {
            ...(permissions?.length && { permissions }),
            ...(description?.trim() && { description: description.trim() }),
          },
        };
        const withProps = withProperties(created, properties);
        trustSource(created.id, source, created.interactive.meta.permissions);
        app.commitNotes([withProps, ...app.latestNotes()]);
        touch(created.id);
        if (open) app.openNote(created.id, undefined, true);
        return { id: created.id, title: created.title, opened: open };
      },
    }),
    defineAgentTool({
      name: "edit_interactive_note",
      label: "Edited interactive note",
      description:
        "Edit an interactive note. Use find and replace for an exact match (unique unless all is true), or source for a full rewrite. Omit permissions to preserve them. An empty array revokes them. Compile errors return updated=false without saving.",
      inputSchema: {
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
      },
      run: async (
        { noteId, find, replace, all, source, permissions, description },
        { app, note: noteOf },
      ) => {
        const note = interactiveNote(noteOf(noteId));
        const current = note.interactive!.source;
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
            : note.interactive!.meta.permissions;
        if (nextSource !== current || permissions !== undefined) {
          trustSource(note.id, nextSource, nextPermissions);
        }
        app.updateNote(note.id, (item) => {
          const prev = item.interactive!;
          const meta = { ...prev.meta };
          if (permissions !== undefined) {
            if (permissions.length) meta.permissions = permissions;
            else delete meta.permissions;
          }
          if (description !== undefined) {
            const trimmed = description.trim();
            if (trimmed) meta.description = trimmed;
            else delete meta.description;
          }
          return {
            ...item,
            updated: Date.now(),
            interactive: { ...prev, source: nextSource, meta },
          };
        });
        return { updated: true, id: note.id, title: note.title };
      },
    }),
    defineAgentTool({
      name: "read_interactive_note",
      label: "Read interactive note",
      description:
        "Read an interactive note's JSX source, metadata, permissions, assets, synced state, and the latest compile/runtime errors and console logs.",
      inputSchema: { noteId },
      run: ({ noteId }, { note: noteOf }) => {
        const note = interactiveNote(noteOf(noteId));
        return {
          id: note.id,
          title: note.title,
          tags: readTags(note),
          source: note.interactive!.source,
          meta: note.interactive!.meta,
          assets: note.interactive!.assets ?? [],
          state: { ...note.interactive!.state, ...readSyncedState(note) },
          diagnostics: readDiagnostics(note.id),
        };
      },
    }),
    defineAgentTool({
      name: "write_interactive_asset",
      label: "Saved asset",
      detail: ["name"],
      description:
        "Write a file into an interactive note's assets/ folder (accessible in the component via itonox.asset(name)). Use encoding 'base64' for images/binary files or 'utf8' for SVG/JSON/text.",
      inputSchema: {
        noteId,
        name: z.string().min(1).max(120),
        content: z.string().max(4_000_000),
        encoding: z.enum(["utf8", "base64"]).optional(),
      },
      run: async (
        { noteId, name, content, encoding = "utf8" },
        { app, note: noteOf },
      ) => {
        const note = interactiveNote(noteOf(noteId));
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
        setAssets(app, note.id, assets);
        return { written: name, assets };
      },
    }),
    defineAgentTool({
      name: "remove_interactive_asset",
      label: "Removed asset",
      detail: ["name"],
      description: "Remove a file from an interactive note's assets/ folder.",
      inputSchema: {
        noteId,
        name: z.string().min(1).max(120),
      },
      run: async ({ noteId, name }, { app, note: noteOf }) => {
        const note = interactiveNote(noteOf(noteId));
        const assets = await itonox.interactive.removeAsset(note.id, name);
        setAssets(app, note.id, assets);
        return { removed: name, assets };
      },
    }),
    defineAgentTool({
      name: "embed_interactive_note",
      label: "Embedded interactive note",
      description:
        "Embed an interactive note on a canvas as an interactive Excalidraw embeddable element. Omit canvasNoteId to embed on the open canvas. Omit x and y to place beside existing elements.",
      inputSchema: {
        interactiveNoteId: z.string().min(1),
        canvasNoteId: z
          .string()
          .optional()
          .describe("Target canvas note ID. Omit for the open canvas."),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().positive().optional(),
        height: z.number().positive().optional(),
      },
      run: async (
        { interactiveNoteId, canvasNoteId, x, y, width, height },
        { note: noteOf, canvas },
      ) => {
        const interactive = interactiveNote(noteOf(interactiveNoteId));
        const target = noteOf(canvasNoteId);
        if (target.kind !== "canvas")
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
          title: interactive.title,
        };
      },
    }),
  ];
}
