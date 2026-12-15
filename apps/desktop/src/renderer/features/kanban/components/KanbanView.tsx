/**
 * Kanban leaf — registered entry point for `leafType: "kanban"` (ADR-042
 * §2.2). Loads the board through `useKanbanBoard` and commits every
 * mutation through the same autosave pipeline; DnD resolves targets at
 * pointermove and commits through the identical `applyMutation` seam.
 */

import { memo, useEffect, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { getViewServices, type ViewProps } from "@workspace/views";
import { useKanbanBoard } from "../hooks/useKanbanBoard";
import {
  addCard,
  addLane,
  archiveCard,
  createCard,
  deleteArchivedCard,
  removeCard,
  removeLane,
  renameLane,
  restoreArchivedCard,
  toggleCard,
  updateCardTitle,
} from "../lib/board";
import { useBoardPrefsStore } from "../store";
import { useKanbanDnd } from "../hooks/useKanbanDnd";
import { KanbanArchive } from "./KanbanArchive";
import { Board } from "./Board";
import { KanbanSettings } from "./KanbanSettings";

export const KanbanView = memo(function KanbanView({ tab }: ViewProps) {
  const {
    board,
    isLoaded,
    hasConflict,
    applyMutation,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useKanbanBoard({ tab });
  const laneWidth = useBoardPrefsStore((s) => s.laneWidth);
  const newCardPosition = useBoardPrefsStore((s) => s.newCardPosition);
  const hideDates = useBoardPrefsStore((s) => s.hideDates);
  const hideTags = useBoardPrefsStore((s) => s.hideTags);
  const dnd = useKanbanDnd({ board, applyMutation });
  // Just-created lane: Board reveals it, opens its header editor, then clears
  // the flag via onFreshConsumed.
  const [freshLaneIndex, setFreshLaneIndex] = useState<number | null>(null);
  const boardContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return getViewServices()?.viewStates?.register(tab.id, {
      getViewState: () => {
        const left = boardContainerRef.current?.scrollLeft ?? 0;
        return {
          type: "kanban",
          boardScrollLeft: left,
        };
      },
    }).dispose;
  }, [tab.id]);

  useEffect(() => {
    const vs = tab.viewState;
    if (
      vs &&
      typeof vs === "object" &&
      "type" in vs &&
      vs.type === "kanban" &&
      "boardScrollLeft" in vs &&
      typeof vs.boardScrollLeft === "number"
    ) {
      if (boardContainerRef.current) {
        boardContainerRef.current.scrollLeft = vs.boardScrollLeft;
      }
    }
  }, [tab.viewState, isLoaded]);


  if (!isLoaded) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--sat-surface-1)] sat-type-body text-[var(--sat-text-secondary)]">
        Loading board…
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--sat-surface-1)] sat-type-body text-[var(--sat-text-secondary)]">
        This note is not a kanban board.
      </div>
    );
  }

  const handleToggle = (laneIndex: number, entryIndex: number) => {
    applyMutation((b) => toggleCard(b, laneIndex, entryIndex));
  };

  const handleRename = (
    laneIndex: number,
    entryIndex: number,
    title: string,
  ) => {
    applyMutation((b) => updateCardTitle(b, laneIndex, entryIndex, title));
  };

  const handleRenameLane = (laneIndex: number, title: string) => {
    applyMutation((b) => renameLane(b, laneIndex, title));
  };

  const handleAddCard = (laneIndex: number, title: string) => {
    applyMutation((b) =>
      addCard(b, laneIndex, createCard(title), newCardPosition),
    );
  };

  const handleAddLane = (title: string) => {
    setFreshLaneIndex(board.lanes.length);
    applyMutation((b) => addLane(b, title));
  };

  const handleArchive = (laneIndex: number, entryIndex: number) => {
    applyMutation((b) => archiveCard(b, laneIndex, entryIndex));
  };

  const handleDelete = (laneIndex: number, entryIndex: number) => {
    applyMutation((b) => removeCard(b, laneIndex, entryIndex));
  };

  const handleRemoveLane = (laneIndex: number) => {
    applyMutation((b) => removeLane(b, laneIndex));
  };

  const handleRestore = (entryIndex: number) => {
    applyMutation((b) => restoreArchivedCard(b, entryIndex, 0));
  };

  const handleDeleteArchived = (entryIndex: number) => {
    applyMutation((b) => deleteArchivedCard(b, entryIndex));
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--sat-surface-1)]">
      {hasConflict && (
        <div className="flex items-center gap-3 px-3 py-2 bg-[color-mix(in_srgb,var(--sat-state-danger) 18%,transparent)] border-b border-[var(--sat-state-danger)] sat-type-body text-[var(--sat-text-primary)] shrink-0">
          <span className="flex-1 sat-type-compact leading-snug">
            File changed externally. Keep your edits or reload from disk?
          </span>
          <Button
            type="button"
            size="xs"
            onClick={() => void resolveConflictKeepMine()}
            className="bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90 border-transparent"
          >
            Keep mine
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void resolveConflictReload()}
            className="bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
          >
            Reload from disk
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <Board
          board={board}
          onToggle={handleToggle}
          onRename={handleRename}
          onRenameLane={handleRenameLane}
          onAddCard={handleAddCard}
          onAddLane={handleAddLane}
          onRemoveLane={handleRemoveLane}
          freshLaneIndex={freshLaneIndex}
          onFreshConsumed={() => setFreshLaneIndex(null)}
          onArchiveCard={handleArchive}
          onDeleteCard={handleDelete}
          laneWidth={laneWidth}
          hideDates={hideDates}
          hideTags={hideTags}
          dnd={dnd}
          containerRef={boardContainerRef}
        />
      </div>

      {board.archive && board.archive.entries.length > 0 && (
        <KanbanArchive
          archive={board.archive}
          onRestore={handleRestore}
          onDelete={handleDeleteArchived}
        />
      )}

      {/* Settings float bottom-right over the board (toolbar removed). */}
      <div className="absolute bottom-3 right-3 z-20">
        <KanbanSettings floating />
      </div>
    </div>
  );
});
