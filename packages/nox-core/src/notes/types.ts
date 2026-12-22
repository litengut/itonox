import type { Component } from "solid-js";
import type { IconNode } from "@nox/ui/Icon";
import type { PropertyValues } from "../properties/types";

export type NoteId = string;

/** Fields shared by every kind, including kinds whose extension is disabled. */
export type Note = {
  id: NoteId;
  properties: PropertyValues;
};

/** Kind → top-level content fields. Each package augments this interface. */
export interface NoteKinds {}

export type NoteKind = keyof NoteKinds & string;
export type NoteOf<K extends NoteKind> = Note & NoteKinds[K];

export type SearchHit = { ref: string; text: string };

/** A part of a note that search matches on its own (a canvas element, say). */
export type SearchPart = {
  /** Identifies the part inside its note; a `match` focuses it. */
  ref: string;
  /** What full-text search matches in the part (may be empty). */
  text: string;
  /** Where the part sits, to read the note's parts in reading order. */
  at?: { x: number; y: number };
};

/** What a semantic index can embed besides text. */
export type EmbedPart =
  | { type: "image"; ref: string; fileId: string; dataURL: string }
  | {
      /** Hand-drawn strokes; `signature` changes when any drawing changes. */
      type: "ink";
      strokes: number;
      signature: string;
    };

/**
 * What a kind knows about its notes. Functions are declared as methods so a
 * spec for one kind registers on `points.noteKinds` (bivariant parameters).
 */
export type NoteKindSpec<K extends NoteKind = NoteKind> = {
  kind: K;
  label: string; // "Canvas"
  untitled: string; // "Untitled canvas"
  icon: IconNode;
  /** Top-level content fields of a new, empty note. */
  create: () => NoteKinds[K];
  /** Copy only the kind's fields. Default: structuredClone. */
  copy?(data: NoteKinds[K]): NoteKinds[K];
  /** Validate/repair data read from disk (untrusted). */
  parse(raw: unknown): NoteKinds[K];
  /** Plain text for search, previews, AI indexing and fingerprints. */
  text(data: NoteKinds[K]): string;
  /**
   * True when the note holds no content of its own (a fresh, untouched note).
   * Kinds without it never count as empty.
   */
  isEmpty?(data: NoteKinds[K]): boolean;
  /** One-line preview for cards; defaults to the first line of `text`. */
  preview?(data: NoteKinds[K]): string;
  /** Shows the note in a tab. */
  view(props: { note: NoteOf<K>; active: boolean }): ReturnType<Component>;
  /** Optional: finer search hits (an element to focus…). */
  search?(data: NoteKinds[K], query: string): SearchHit[];
  /**
   * Optional: the visible parts search and the semantic index treat apart
   * (rank, focus and chunk each by itself), in document order.
   */
  searchParts?(data: NoteKinds[K]): SearchPart[];
  /** Optional: images and drawings the semantic index embeds as pictures. */
  embedParts?(data: NoteKinds[K]): EmbedPart[];
};

export type ConflictInfo = {
  of: NoteId; // the note this copy was split from
  source: string; // sync provider id: "git", "onenote"
  at: number;
  summary?: string;
};

/** Who caused a change. */
export type ChangeOrigin = "user" | "sync" | "agent";
