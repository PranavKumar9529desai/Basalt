/**
 * Kanban board load + autosave — the `useCanvasPersistence` pattern
 * (ADR-035, reused by ADR-050 §2.4): load via `read_kanban` on mount,
 * 450 ms debounced `save_kanban` on mutation, flush on unmount ONLY when
 * loaded AND dirty. Never saves before the first load resolves.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LeafProps, LeafServices } from "@workspace/views";
import { useLeafServices } from "@workspace/views";
import type { KanbanBoard } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseKanbanBoardOptions {
  tab: LeafProps["tab"];
}

export function useKanbanBoard({ tab }: UseKanbanBoardOptions) {
  let services: LeafServices | null = null;
  try {
    services = useLeafServices();
  } catch {
    // Leaf services may be omitted in isolated unit tests
  }
  const servicesRef = useRef(services);
  servicesRef.current = services;

  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const boardRef = useRef<KanbanBoard | null>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLoadedRef = useRef(false);
  const isDirtyRef = useRef(false);

  const saveBoardNow = useCallback(async () => {
    // Guard 1: never save before the board finished loading
    if (!isLoadedRef.current) return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    try {
      await invoke("save_kanban", { path: tab.path, board: boardRef.current });
      isDirtyRef.current = false;
      servicesRef.current?.markTabDirty(tab.id, false);
    } catch (e) {
      console.error("Failed to save kanban board", e);
    }
  }, [tab.path, tab.id]);

  const triggerSave = useCallback(() => {
    if (!isLoadedRef.current) return;
    isDirtyRef.current = true;
    servicesRef.current?.markTabDirty(tab.id, true);

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      void saveBoardNow();
    }, SAVE_DEBOUNCE_MS);
  }, [saveBoardNow, tab.id]);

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
      isLoadedRef.current = true;
      isDirtyRef.current = false;
      setIsLoaded(true);
      servicesRef.current?.markTabDirty(tab.id, false);
    } catch (e) {
      console.error("Failed to load kanban board", e);
      isLoadedRef.current = true;
      setIsLoaded(true);
    }
  }, [tab.path, tab.id]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  // Flush pending save on unmount / tab close ONLY if loaded AND dirty
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (isLoadedRef.current && isDirtyRef.current) {
        invoke("save_kanban", {
          path: tab.path,
          board: boardRef.current,
        }).catch(console.error);
        servicesRef.current?.markTabDirty(tab.id, false);
      }
    };
  }, [tab.path, tab.id]);

  return {
    board,
    isLoaded,
    applyMutation,
    saveBoardNow,
  };
}
