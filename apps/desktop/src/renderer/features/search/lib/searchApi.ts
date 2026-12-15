import {
  createDirectTransport,
  queries,
  type DirectPortLike,
  type DirectTransport,
  type SendOutcome,
  type Suggestion,
  type TransportOutcome,
} from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { basename, stemOf } from "@workspace/ui";
import { isMarkdownPath } from "@workspace/utils";

import type { FileResult, SearchContentResult, SearchOptions } from "../types";

/** Per-slice sequence guard for stale async responses. */
export interface SeqGuard {
  /** Allocate the next sequence; pair with `isCurrent`. */
  next: () => number;
  /** True when `seq` is the newest allocation. */
  isCurrent: (seq: number) => boolean;
}

/**
 * The search modal runs three independent async channels (search, switcher,
 * preview) that must each drop out-of-order responses — a slower earlier
 * query returning after a newer one would overwrite fresher results (the
 * classic search-as-you-type flicker). Each channel gets its own guard.
 */
export function createSeqGuard(): SeqGuard {
  let latest = 0;
  return {
    next: () => ++latest,
    isCurrent: (seq) => seq === latest,
  };
}

/*
 * The module-level singletons below are gone: each channel now owns its guard
 * inside `createResultChannel` (search/store.ts), so nothing outside this file
 * allocated sequence numbers. `createSeqGuard` stays exported as the one
 * factory the store and the preview path construct their guards from.
 */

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

const queryEndpoints = queries as unknown as Record<
  string,
  | ((args?: Record<string, unknown>) => Promise<SendOutcome<unknown>>)
  | undefined
>;

function mapFailureCode(code: string): string {
  switch (code) {
    case "unknown_endpoint":
    case "bulk_on_host_router":
      return "unknown_command";
    case "request_failed":
      return "internal";
    default:
      return code;
  }
}

const querySurface: DirectCoreSurface = {
  invokeCoded: async (command, args) => {
    const endpoint = queryEndpoints[command];
    if (!endpoint) {
      return {
        ok: false,
        error: { code: "unknown_command", message: command },
      };
    }
    const outcome = await endpoint(args);
    return outcome.ok
      ? { ok: true, value: outcome.value }
      : {
          ok: false,
          error: {
            code: mapFailureCode(outcome.error.code),
            message: outcome.error.message,
          },
        };
  },
  invokeBinary: async () => {
    throw new Error("binary commands unavailable on the query-table port");
  },
  invokeBytesCoded: async () => ({
    ok: false,
    error: {
      code: "unknown_command",
      message: "byte commands unavailable on the query-table port",
    },
  }),
};

/** In-process port answering direct frames from the platform query table. */
class QueryTablePort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, querySurface).then((frame) => {
      this.onmessage?.({ data: frame });
    });
  }

  start(): void {}
}

let defaultTransport: DirectTransport | undefined;

function resolveTransport(transport?: DirectTransport): DirectTransport {
  defaultTransport ??= createDirectTransport({ port: new QueryTablePort() });
  return transport ?? defaultTransport;
}

/**
 * Droppable sentinel for a superseded query: a newer query owns the channel
 * by then, so the caller's per-channel sequence guard discards it.
 */
export class SupersededQueryError extends Error {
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
  if (code === "stale_generation" || code === "aborted") {
    throw new SupersededQueryError(endpoint, message);
  }
  throw new Error(`${endpoint} failed (${code}): ${message}`);
}

/** Full-text tantivy search for the search modal. */
export const searchContent = async (
  query: string,
  limit: number,
  options?: SearchOptions,
  transport?: DirectTransport,
): Promise<SearchContentResult> => {
  const result = unwrap(
    await resolveTransport(transport).send<SearchContentResult>(
      "search_content",
      { query, limit, options },
    ),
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
  transport?: DirectTransport,
): Promise<FileResult[]> => {
  const suggestions = unwrap(
    await resolveTransport(transport).send<Suggestion[]>("suggest", {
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
  transport?: DirectTransport,
): Promise<string> =>
  unwrap(
    await resolveTransport(transport).send<string>("open_note", { path }),
    "open_note",
  );
