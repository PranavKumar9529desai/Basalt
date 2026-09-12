/**
 * Kanban leaf — registered entry point for `leafType: "kanban"` (ADR-050
 * §2.2). Loads the board through `useKanbanBoard` and commits every
 * mutation through the same autosave pipeline; DnD resolves targets at
 * pointermove and commits through the identical `applyMutation` seam.
 */

import { memo } from "react";
import type { LeafProps } from "@workspace/views";
import { useKanbanBoard } from "../hooks/useKanbanBoard";
import { addCard, createCard, toggleCard, updateCardTitle } from "../lib/board";
import { useKanbanDnd } from "../lib/dnd";
import { Board } from "./Board";

export const KanbanView = memo(function KanbanView({ tab }: LeafProps) {
  const { board, isLoaded, applyMutation } = useKanbanBoard({ tab });

  if (!isLoaded) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--sat-surface-1,#121110)] text-[13px] text-[var(--sat-text-secondary)]">
        Loading board…
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--sat-surface-1,#121110)] text-[13px] text-[var(--sat-text-secondary)]">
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

  const handleAddCard = (laneIndex: number, title: string) => {
    applyMutation((b) => addCard(b, laneIndex, createCard(title)));
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1,#121110)]">
      <Board
        board={board}
        onToggle={handleToggle}
        onRename={handleRename}
        onAddCard={handleAddCard}
        dnd={useKanbanDnd({ board, applyMutation })}
      />
    </div>
  );
});