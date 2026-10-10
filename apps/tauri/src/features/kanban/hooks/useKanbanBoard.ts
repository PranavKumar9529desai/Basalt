/**
 * Kanban board load + autosave (ADR-042 §2.4) — the `useDocumentModel` config
 * call: load via `read_kanban` on mount, 450 ms debounced `save_kanban` on
 * mutation, flush on unmount ONLY when loaded AND dirty.
 *
 * The load/dirty/debounce/flush policy and the state + mutation glue live in
 * `useDocumentModel` (packages/views); this hook supplies only the
 * board-shaped commands and renames the doc to `board` for its callers.
 */

import { invoke } from "@tauri-apps/api/core";
import type { LeafProps } from "@workspace/views";
import { useDocumentModel } from "@workspace/views";
import type { KanbanBoard } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseKanbanBoardOptions {
  tab: LeafProps["tab"];
}

export function useKanbanBoard({ tab }: UseKanbanBoardOptions) {
  const {
    doc: board,
    isLoaded,
    applyMutation,
    saveNow,
  } = useDocumentModel<KanbanBoard>({
    tab,
    debounceMs: SAVE_DEBOUNCE_MS,
    label: "kanban board",
    read: () => invoke<KanbanBoard>("read_kanban", { path: tab.path }),
    persist: (b) => invoke("save_kanban", { path: tab.path, board: b }),
  });

  return {
    board,
    isLoaded,
    applyMutation,
    saveBoardNow: saveNow,
  };
}
