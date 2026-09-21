/**
 * Kanban board load + autosave — the `useCanvasPersistence` pattern
 * (ADR-035, reused by ADR-050 §2.4): load via `read_kanban` on mount,
 * 450 ms debounced `save_kanban` on mutation, flush on unmount ONLY when
 * loaded AND dirty. The load/dirty/debounce/flush policy lives in
 * `useDebouncedDocument`; this hook supplies the board-shaped callbacks.
 * Never saves before the first load resolves.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LeafProps } from "@workspace/views";
import { useDebouncedDocument } from "@workspace/views";
import type { KanbanBoard } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseKanbanBoardOptions {
  tab: LeafProps["tab"];
}

export function useKanbanBoard({ tab }: UseKanbanBoardOptions) {
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const boardRef = useRef<KanbanBoard | null>(null);

  const {
    isLoaded,
    markLoaded,
    saveNow: saveBoardNow,
    triggerSave,
  } = useDebouncedDocument<KanbanBoard>({
    tab,
    debounceMs: SAVE_DEBOUNCE_MS,
    serialize: () => boardRef.current!,
    persist: (b) => invoke("save_kanban", { path: tab.path, board: b }),
  });

  /**
   * Commit a pure board mutation: render the new state immediately, then
   * debounce the write. Reading from `boardRef` keeps the updater free of
   * side effects (safe under StrictMode double-invocation).
   */
  const applyMutation = useCallback(
    (mutate: (board: KanbanBoard) => KanbanBoard) => {
      const prev = boardRef.current;
      if (!prev) return;
      const next = mutate(prev);
      boardRef.current = next;
      setBoard(next);
      triggerSave();
    },
    [triggerSave],
  );

  const loadBoard = useCallback(async () => {
    try {
      const loaded: KanbanBoard = await invoke("read_kanban", {
        path: tab.path,
      });
      boardRef.current = loaded;
      setBoard(loaded);
      markLoaded();
    } catch (e) {
      console.error("Failed to load kanban board", e);
      // Load failure still unblocks the UI (empty board) — a failed read
      // must not leave the tab stuck on "isLoaded=false".
      markLoaded();
    }
  }, [tab.path, markLoaded]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  return {
    board,
    isLoaded,
    applyMutation,
    saveBoardNow,
  };
}
