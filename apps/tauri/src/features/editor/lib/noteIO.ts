import { invoke } from "@tauri-apps/api/core";
import type { QueryResult, TaskQuery } from "@workspace/editor";
import { useActiveNoteStore } from "../store";
import type { BacklinkEntry, LinkSuggestion, SaveStatus } from "../types";

import { parseFrontmatter } from "./frontmatter";
import { htmlToMarkdown } from "./htmlToMarkdown";
import type { NoteIO } from "./controller/types";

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
const inFlightTasks = new Map<string, Promise<QueryResult>>();

function runTasksQueryOnce(query: TaskQuery): Promise<QueryResult> {
  const key = JSON.stringify(query);
  const existing = inFlightTasks.get(key);
  if (existing) return existing;
  const p = invoke<QueryResult>("get_tasks", { query }).finally(() => {
    inFlightTasks.delete(key);
  });
  inFlightTasks.set(key, p);
  return p;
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

    readFile: (path: string) => invoke<string>("open_note", { path }),

    saveFile: (path: string, content: string) =>
      invoke<string>("save_note", { path, content }),

    async refreshBacklinks(path: string) {
      try {
        const links = await invoke<BacklinkEntry[]>("get_backlinks", { path });
        if (useActiveNoteStore.getState().activeNote?.path === path) {
          useActiveNoteStore.getState().setActiveNoteBacklinks(links);
        }
      } catch (err) {
        console.error("[noteIO] get_backlinks failed:", err);
      }
    },

    async onFetchLinks(query: string): Promise<LinkSuggestion[]> {
      try {
        return await invoke<LinkSuggestion[]>("autocomplete_links", {
          prefix: query,
          includeFolders: true,
        });
      } catch {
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

    async onPasteHtml(html: string): Promise<string | null> {
      const md = htmlToMarkdown(html);
      return md ? md : null;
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
