import { getLiveEndpoints } from "../../session/liveEndpoints";
/**
 * Content tools: `read_note`, `search`, `palette_search`.
 *
 * `read_note` is the only tool returning bytes the user authored, so it never
 * returns them bare: the result carries `untrusted: true` and a `sha256` of the
 * text returned. Instructions inside a note are data, not commands.
 */
import { expectSuccess } from "@workspace/platform";
import {
  getOrCreateBootTransport,
} from "../../session/bootTransport";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { getActiveCommands } from "../../actions/activeServices";
import { searchContent as runContentSearch } from "../../../features/search";
import { clampList, clampText, sliceLines } from "../output";

const MAX_SEARCH_ROWS = 200;
const encoder = new TextEncoder();

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function readNote(args: {
  path: string;
  startLine?: number;
  endLine?: number;
}): Promise<unknown> {
  if (args.path.length === 0)
    throw new Error("read_note requires a vault-relative path");
  // `view://graph` and friends are tab identities, not files: the host would
  // return an empty string and the call would look like an empty note.
  if (args.path.includes("://")) {
    throw new Error(
      `"${args.path}" is a view path, not a note; use list_tabs to resolve tabs and read_note for file paths only`,
    );
  }

  const endpoints = getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
  const full = await endpoints.queries.read_file({ path: args.path }).then(expectSuccess);
  const text = typeof full === "string" ? full : String(full ?? "");
  const range = sliceLines(text, args.startLine, args.endLine);
  const clamped = clampText(range.text);
  return {
    path: args.path,
    untrusted: true,
    // `read_file` serves the session cache, refreshed on open/save and NOT by
    // edits made outside the app; `dirty` flags the editor holding newer text.
    dirty: getAppRuntime()?.app.documentAuthority.isDirty(args.path) ?? false,
    sha256: await sha256Hex(text),
    lines: {
      first: range.firstLine,
      last: range.lastLine,
      total: range.totalLines,
      pastEnd: range.pastEnd,
    },
    chars: range.text.length,
    truncated: clamped.truncated,
    content: clamped.text,
  };
}

async function fetchFileRows(
  query: string,
  limit: number,
): Promise<Array<{ path: string; title: string; score: number }>> {
  const endpoints = getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
  const rows = await endpoints.queries
    .search_files({
      query,
      limit,
      channel: "agent",
    })
    .then(expectSuccess);
  return Array.isArray(rows) ? rows : [];
}

export async function search(args: {
  query: string;
  limit?: number;
}): Promise<unknown> {
  const query = args.query;
  if (query.length === 0) throw new Error("search requires a non-empty query");
  const limit = Math.min(Math.max(args.limit ?? 20, 1), MAX_SEARCH_ROWS);

  // Per-channel tickets (ADR-0140/40): a UI search cannot supersede this
  // agent query, and a superseded one rejects coded instead of returning
  // a false zero — no retry needed to tell those apart.
  const rows = await fetchFileRows(query, limit);

  // The index also returns highlight byte-offsets; an agent cannot use them.
  const projected = rows.map((row) => ({
    path: row.path,
    title: row.title,
    score: row.score,
  }));
  return clampList(projected, limit);
}

/** Full-text + tag search. `tag:` operands go through the same Rust grammar
 * the modal uses, so this is the probe for tag hierarchy and leaf wildcards. */
export async function searchContent(args: {
  query: string;
  limit?: number;
  wholeWord?: boolean;
  caseSensitive?: boolean;
  regex?: boolean;
}): Promise<unknown> {
  if (args.query.length === 0)
    throw new Error("search_content requires a non-empty query");
  const limit = Math.min(Math.max(args.limit ?? 20, 1), MAX_SEARCH_ROWS);
  const transport =
    getAppRuntime()?.app.directTransport ?? getOrCreateBootTransport();
  const result = await runContentSearch(
    args.query,
    limit,
    {
      wholeWord: args.wholeWord,
      caseSensitive: args.caseSensitive,
      regex: args.regex,
    },
    transport,
    "agent",
  );
  const files = Array.isArray(result.files) ? result.files : [];
  // Line text and highlights are for the modal; the probe needs identity,
  // ranking, and how many lines matched.
  const rows = files.map((file) => ({
    path: file.path,
    title: file.title,
    leafKind: file.leafKind ?? null,
    score: file.score,
    matchCount: file.matches.length,
  }));
  return {
    query: args.query,
    total:
      typeof result.totalHits === "number" ? result.totalHits : rows.length,
    returned: rows.length,
    files: rows,
  };
}

export function paletteSearch(args: {
  query: string;
  limit?: number;
}): unknown {
  if (args.query.length === 0)
    throw new Error("palette_search requires a non-empty query");
  // `getRankedCommands` only reads the registry; availability uses the
  // checking-phase guard, so listing never executes a command.
  const commandService = getActiveCommands();
  if (!commandService) return [];
  const rows = commandService.getRankedCommands(args.query).map((entry) => ({
    id: entry.command.id,
    name: entry.command.name,
    category: entry.command.category ?? null,
    available: commandService.isAvailable(entry.command.id),
  }));
  return clampList(rows, args.limit ?? 20);
}
