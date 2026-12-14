import type { Appearance } from "@itonox/core/register";
import type { Note } from "@itonox/notes";
import type { NoteChange } from "./sdk";

export type TagSummary = { tag: string; color?: string; icon?: string };

export type SandboxSnapshot = {
  notes: Note[];
  definitions: import("@itonox/tags/properties/types").PropertyDefinition[];
  tags: TagSummary[];
  appearance: Appearance;
  localState?: Record<string, unknown>;
};

export type NodeAction =
  | { type: "update"; id: string; change: NoteChange }
  | {
      type: "create";
      id: string;
      kind: "markdown" | "canvas";
      title: string;
      tags?: string[];
      markdown?: string;
    }
  | { type: "open"; id: string }
  | { type: "state"; key: string; json: string }
  | { type: "local"; key: string; json: string };

export type HostToSandbox =
  | {
      type: "render";
      noteId: string;
      code: string;
      css: string;
      snapshot: SandboxSnapshot;
      /** Report the main scroller and hide its scrollbar (see app/scrollRail.ts). */
      rail?: boolean;
    }
  | ({
      /**
       * What changed since the last message. `notes` holds only changed or
       * added notes; `ids` is the full note order, sent when it changed.
       */
      type: "patch";
      notes?: Note[];
      ids?: string[];
    } & Partial<Omit<SandboxSnapshot, "notes" | "localState">>)
  | { type: "scroll"; to?: number; by?: number };

/**
 * The note's main scroller: scroll metrics, and its box inside the frame.
 * `height` 0 means nothing scrolls. `scrolled` is set when it moved.
 */
export type RailReport = {
  type: "rail";
  scrolled: boolean;
  top: number;
  height: number;
  client: number;
  boxTop: number;
  boxHeight: number;
};

export type SandboxToHost =
  | { type: "ready" }
  | { type: "mounted"; noteId: string }
  | { type: "error"; noteId: string; message: string }
  | {
      type: "log";
      noteId: string;
      level: "log" | "info" | "warn" | "error";
      text: string;
    }
  | { type: "action"; noteId: string; action: NodeAction }
  | RailReport;

export const sandboxConnectType = "itonox-sandbox-connect";
