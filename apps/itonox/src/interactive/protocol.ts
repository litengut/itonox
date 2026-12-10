import type { Appearance } from "../app/types";
import type { Note } from "../notes";
import type { NoteChange } from "./sdk";

export type TagSummary = { tag: string; color?: string; icon?: string };

export type SandboxSnapshot = {
  notes: Note[];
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
    }
  | {
      type: "snapshot";
      snapshot: Omit<SandboxSnapshot, "localState">;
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
  | { type: "action"; noteId: string; action: NodeAction };

export const sandboxConnectType = "itonox-sandbox-connect";
