import { SingleFlight } from "@workspace/ui";
import { invoke } from "@workspace/platform";
import type { QueryResult, TaskQuery } from "@workspace/editor";
import { useActiveNoteStore } from "../store";
import type { LinkSuggestion, SaveStatus } from "../types";

import { parseFrontmatter } from "./frontmatter";
import type { NoteIO } from "./controller/types";

/** One row from the unified `suggest` endpoint
 *  (`crates/basalt-search/src/suggest`). */
interface SuggestSuggestion {
  path: string;
  name: string;
  title: string;
  folder: string;
  backlinks: number;
  ambiguous: boolean;
  kind: "note" | "folder";
  score: number;
}

/**
 * Stateless note I/O service — the invoke wrappers behind `useNoteIO`,
 * React-free so the controller and tests can build a real `NoteIO` without
 * a component tree (the controller already treats `NoteIO` as its interface).
 *
 * Owns NO document state: the document lives in CodeMirror (per-tab
 * EditorStates owned by EditorView). This module only wraps IPC and the
 * single-flight policy; the two UI setters (status line, save status) are
 * injected so the service stays pure.
 */

/**
 * Single-flight dedup for task queries — if multiple widgets fire the same
 * query simultaneously (e.g. multiple ```tasks blocks in one note), only one
 * IPC round-trip is made. The entry is removed once the promise settles so
 * stale results never stick around.
 */
const taskQueryFlight = new SingleFlight<QueryResult>();

function runTasksQueryOnce(query: TaskQuery): Promise<QueryResult> {
  return taskQueryFlight.do(JSON.stringify(query), () =>
    invoke<QueryResult>("get_tasks", { query }),
  );
}

/**
 * In-flight single-flight map for active open_note requests.
 * Deduplicates concurrent and speculative pre-reads on the way to the core
 * process without introducing a secondary in-memory cache above Rust Moka.
 */
const readFlight = new SingleFlight<string>();

export function prefetchNote(path: string): Promise<string> {
  if (!path || path.startsWith("view://")) return Promise.resolve("");
  return readFlight.do(path, () => invoke<string>("open_note", { path }));
}

export function invalidateNoteCache(path?: string): void {
  if (path) {
    readFlight.forget(path);
  } else {
    readFlight.clear();
  }
}

/** One paste through `basalt-paste::normalize`. */
interface NormalizePasteResult {
  markdown: string;
  lane: "markdown" | "inlineHtml" | "svgAsset" | "widgetAsset";
  assets: { url: string; alt: string | null }[];
  warnings: string[];
}

interface NoteIOUi {
  /** Status line under the editor (I/O feedback: save/open errors). */
  setStatus: (status: string | null) => void;
  /** Active tab's save state (saved | saving | unsaved | conflict). */
  setSaveStatus: (status: SaveStatus) => void;
}

/** Build the full `NoteIO` contract with the UI setters wired in. */
export function createNoteIO({ setStatus, setSaveStatus }: NoteIOUi): NoteIO {
  return {
    setStatus,
    setSaveStatus,

    readFile: (path: string) => prefetchNote(path),

    saveFile: (path: string, content: string) => {
      invalidateNoteCache(path);
      return invoke<string>("save_note", { path, content });
    },

    async onFetchLinks(query: string): Promise<LinkSuggestion[]> {
      try {
        // One suggester for every surface: graph-supplied candidates (link keys,
        // backlinks) scored by the shared matcher. `mode: "link"` ranks by
        // popularity and flags ambiguous titles.
        const suggestions = await invoke<SuggestSuggestion[]>("suggest", {
          query,
          mode: "link",
          limit: 20,
        });
        return suggestions.map((s) => ({
          name: s.name,
          path: s.path,
          type: s.kind,
        }));
      } catch (err) {
        // A rejected wire contract must not look like "this vault has no matches".
        console.error("[noteIO] suggest failed:", err);
        return [];
      }
    },

    async onFetchTags(query: string): Promise<string[]> {
      try {
        return await invoke<string[]>("autocomplete_tags", { prefix: query });
      } catch {
        return [];
      }
    },

    runQuery: (dql: string) =>
      invoke<QueryResult>("run_query", { dql }),

    runTasksQuery: (query: TaskQuery) => runTasksQueryOnce(query),

    async onPasteImage(
      data: Uint8Array,
      filename: string,
      rgba?: { width: number; height: number },
    ): Promise<string | null> {
      try {
        const notePath = useActiveNoteStore.getState().activeNote?.path ?? null;
        const result = await invoke<{
          path: string;
          name: string;
        }>("save_attachment", {
          name: filename,
          data: Array.from(data),
          notePath,
          rgba,
        });
        return result.path;
      } catch (err) {
        console.error("[noteIO] save_attachment failed:", err);
        return null;
      }
    },

    async onPasteHtml(
      html: string,
      sourceUrl?: string | null,
      plain?: string,
    ): Promise<string | null> {
      try {
        const result = await invoke<NormalizePasteResult>("normalize_paste", {
          html,
          plain: plain ?? "",
          sourceUrl: sourceUrl ?? null,
        });
        const warning = result.warnings[0];
        if (warning) setStatus(warning);
        return result.markdown ? result.markdown : null;
      } catch (err) {
        // The plain flavour is already in the document; one warning, no throw.
        console.error("[noteIO] normalize_paste failed:", err);
        setStatus("Paste conversion failed — plain text was kept.");
        return null;
      }
    },

    async onPasteFile(uri: string, _filename: string): Promise<string | null> {
      try {
        const notePath = useActiveNoteStore.getState().activeNote?.path ?? null;
        const result = await invoke<{
          path: string;
          name: string;
        }>("copy_attachment_from_path", {
          sourcePath: uri,
          notePath,
        });
        // The paste pipeline inserts this string verbatim — emit the embed.
        return `![[${result.path}]]`;
      } catch (err) {
        console.error("[noteIO] copy_attachment_from_path failed:", err);
        return null;
      }
    },

    urlLinkFormatter: (url: string, selectionText: string): string =>
      `[${selectionText}](${url})`,

    parseFrontmatter,
  };
}
