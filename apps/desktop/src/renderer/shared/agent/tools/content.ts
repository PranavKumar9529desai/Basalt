/**
 * Content tools: `read_note`, `search`, `palette_search`.
 *
 * `read_note` is the only tool returning bytes the user authored, so it never
 * returns them bare: the result carries `untrusted: true` and a `sha256` of the
 * text returned. Instructions inside a note are data, not commands.
 */
import { invoke } from "@workspace/platform";
import { commandService } from "@workspace/commands";
import { editorControllerRegistry } from "../../../features/editor";
import { clampList, clampText, sliceLines } from "../output";

const MAX_SEARCH_ROWS = 200;
const encoder = new TextEncoder();

function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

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
  if (args.path.length === 0) throw new Error("read_note requires a vault-relative path");
  // `view://graph` and friends are tab identities, not files: the host would
  // return an empty string and the call would look like an empty note.
  if (args.path.includes("://")) {
    throw new Error(
      `"${args.path}" is a view path, not a note; use list_tabs to resolve tabs and read_note for file paths only`,
    );
  }

  const full = await invoke<string>("read_file", { path: args.path });
  const text = typeof full === "string" ? full : String(full ?? "");
  const range = sliceLines(text, args.startLine, args.endLine);
  const clamped = clampText(range.text);
  return {
    path: args.path,
    untrusted: true,
    // `read_file` serves the session cache, refreshed on open/save and NOT by
    // edits made outside the app; `dirty` flags the editor holding newer text.
    dirty: editorControllerRegistry.isPathDirty(args.path),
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
  const rows = await invoke<Array<{ path: string; title: string; score: number }>>("search_files", {
    query,
    limit,
  });
  return Array.isArray(rows) ? rows : [];
}

export async function search(args: { query: string; limit?: number }): Promise<unknown> {
  const query = args.query;
  if (query.length === 0) throw new Error("search requires a non-empty query");
  const limit = Math.min(Math.max(args.limit ?? 20, 1), MAX_SEARCH_ROWS);

  // `search_files` shares a cancellation sequence with the quick switcher, so a
  // concurrent UI search can cancel this one and return zero rows. One retry
  // separates "no match" from "cancelled" before reporting zero.
  let rows = await fetchFileRows(query, limit);
  if (rows.length === 0) {
    await delay(80);
    rows = await fetchFileRows(query, limit);
  }

  // The index also returns highlight byte-offsets; an agent cannot use them.
  const projected = rows.map((row) => ({ path: row.path, title: row.title, score: row.score }));
  return clampList(projected, limit);
}

export function paletteSearch(args: { query: string; limit?: number }): unknown {
  if (args.query.length === 0) throw new Error("palette_search requires a non-empty query");
  // `getRankedCommands` only reads the registry; availability uses the
  // checking-phase guard, so listing never executes a command.
  const rows = commandService.getRankedCommands(args.query).map((entry) => ({
    id: entry.command.id,
    name: entry.command.name,
    category: entry.command.category ?? null,
    available: commandService.isAvailable(entry.command.id),
  }));
  return clampList(rows, args.limit ?? 20);
}
