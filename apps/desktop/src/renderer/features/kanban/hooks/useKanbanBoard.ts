/**
 * Kanban board load + autosave (ADR-042 §2.4) — the `useDocumentModel` config
 * call: load via `read_kanban` on mount, 450 ms debounced `save_kanban` on
 * mutation, flush on unmount ONLY when loaded AND dirty.
 *
 * The load/dirty/debounce/flush policy and the state + mutation glue live in
 * `useDocumentModel` (packages/views); this hook supplies only the
 * board-shaped commands and renames the doc to `board` for its callers.
 */

import { expectSuccess } from "@workspace/platform";
import type { ViewProps } from "@workspace/views";
import {
  useDocumentModel,
  useViewServices,
  getViewEndpoints,
} from "@workspace/views";
import type { KanbanBoard } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseKanbanBoardOptions {
  tab: ViewProps["tab"];
}

export function useKanbanBoard({ tab }: UseKanbanBoardOptions) {
  const queries =
    useViewServices()?.endpoints?.queries ?? getViewEndpoints().queries;
  const {
    doc: board,
    isLoaded,
    hasConflict,
    applyMutation,
    saveNow,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useDocumentModel<KanbanBoard>({
    tab,
    debounceMs: SAVE_DEBOUNCE_MS,
    label: "kanban board",
    guardExternalChanges: true,
    read: () => queries.read_kanban({ path: tab.path }).then(expectSuccess),
    readWithRev: () =>
      queries
        .read_kanban_with_rev({ path: tab.path })
        .then(expectSuccess)
        .then((loaded) => ({ doc: loaded.board, rev: loaded.rev })),
    persist: (b, cas) =>
      queries
        .save_kanban({
          path: tab.path,
          board: b,
          expected_rev: cas.expectedRev,
          force: cas.force,
        })
        .then(expectSuccess),
  });

  return {
    board,
    isLoaded,
    hasConflict,
    applyMutation,
    saveBoardNow: saveNow,
    resolveConflictKeepMine,
    resolveConflictReload,
  };
}
