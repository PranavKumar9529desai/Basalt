import {
  type DirectTransport,
  type Suggestion,
  type TransportOutcome,
} from "@workspace/platform";
import { basename, stemOf } from "@workspace/ui";
import { hasErrorCode, isMarkdownPath, isSuperseded } from "@workspace/utils";

import type { FileResult, SearchContentResult, SearchOptions } from "../types";

/**
 * Offer the "Create new note" row unless a Markdown note already matches the
 * query. A same-stem `.base`/`.pdf` does not suppress creation: the note being
 * created is Markdown, so only `.md`/`.markdown` files collide with it.
 */
export const canCreateSwitcher = (
  query: string,
  results: FileResult[],
): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return !results.some((r) => {
    if (!isMarkdownPath(r.path)) return false;
    const raw = basename(r.path);
    return stemOf(r.path).toLowerCase() === q || raw.toLowerCase() === q;
  });
}


/**
 * Droppable sentinel for a superseded query: a newer query owns the channel
 * by then, so the caller's per-channel sequence guard discards it.
 */
export class SupersededQueryError extends Error {
  readonly code = "superseded" as const;
  readonly endpoint: string;

  constructor(endpoint: string, message: string) {
    super(message);
    this.name = "SupersededQueryError";
    this.endpoint = endpoint;
  }
}

function unwrap<T>(outcome: TransportOutcome<T>, endpoint: string): T {
  if (outcome.ok) return outcome.value;
  const { code, message } = outcome.error;
  // Core `superseded` (ticket cancellation) and transport-local
  // `aborted` are droppable; `stale_generation` is the frame fence and
  // falls through as its own coded error.
  if (isSuperseded(outcome.error) || hasErrorCode(outcome.error, "aborted")) {
    throw new SupersededQueryError(endpoint, message);
  }
  throw new Error(`${endpoint} failed (${code}): ${message}`);
}

/** Owning surface of a content query; Rust tickets are per-channel
 * (ADR-0140 decision 40), so surfaces never supersede each other. */
export type SearchContentChannel = "overlay" | "dock" | "agent";

/** Full-text tantivy search for the search modal. */
export const searchContent = async (
  query: string,
  limit: number,
  options: SearchOptions | undefined,
  transport: DirectTransport,
  channel: SearchContentChannel = "overlay",
  contextLines?: number,
): Promise<SearchContentResult> => {
  const payload: Record<string, unknown> = { query, limit, options, channel };
  if (contextLines !== undefined) {
    payload.context_lines = contextLines;
  }
  const result = unwrap(
    await transport.send<SearchContentResult>("search_content", payload),
    "search_content",
  );
  return {
    ...result,
    files: result.files.map((file) => ({
      ...file,
      leafKind: file.leafKind ?? null,
    })),
  };
};

/**
 * Quick switcher results, from the same suggester the `[[…]]` popup uses.
 * `mode: "open"` ranks by match quality only — popularity is a link signal, not
 * an "open this file" signal.
 */
export const searchFiles = async (
  query: string,
  limit: number,
  transport: DirectTransport,
): Promise<FileResult[]> => {
  const suggestions = unwrap(
    await transport.send<Suggestion[]>("suggest", {
      query,
      mode: "open",
      limit,
    }),
    "suggest",
  );
  return suggestions.map((s) => ({
    path: s.path,
    title: s.title,
    score: s.score,
    indices: s.indices,
    folder: s.folder,
    indicesBasis: s.indicesBasis,
    leafKind: s.leafKind ?? null,
  }));
};

/** Read a file's text for the search preview pane. */
export const openFileForPreview = async (
  path: string,
  transport: DirectTransport,
): Promise<string> =>
  unwrap(
    await transport.send<string>("open_note", { path }),
    "open_note",
  );
