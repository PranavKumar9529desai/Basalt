/**
 * Kanban leaf — registered entry point for `leafType: "kanban"` (ADR-050
 * §2.2). Loads the board through `useKanbanBoard` and commits every
 * mutation through the same autosave pipeline; DnD resolves targets at
 * pointermove and commits through the identical `applyMutation` seam.
 */

import { memo } from "react";
import type { LeafProps } from "@workspace/views";
import { useKanbanBoard } from "../hooks/useKanbanBoard";
import {
  addCard,
  archiveCard,
  createCard,
  deleteArchivedCard,
  removeCard,
  restoreArchivedCard,
  toggleCard,
  updateCardTitle,
} from "../lib/board";
import { useBoardPrefsStore } from "../lib/prefs-store";
import { useKanbanDnd } from "../lib/dnd";
import { ArchivePanel } from "./ArchivePanel";
import { Board } from "./Board";
import { SettingsPanel } from "./SettingsPanel";

export const KanbanView = memo(function KanbanView({ tab }: LeafProps) {
  const { board, isLoaded, applyMutation } = useKanbanBoard({ tab });
  const { laneWidth, newCardPosition, hideDates, hideTags } =
    useBoardPrefsStore();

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
    applyMutation((b) =>
      addCard(b, laneIndex, createCard(title), newCardPosition),
    );
  };

  const handleArchive = (laneIndex: number, entryIndex: number) => {
    applyMutation((b) => archiveCard(b, laneIndex, entryIndex));
  };

  const handleDelete = (laneIndex: number, entryIndex: number) => {
    applyMutation((b) => removeCard(b, laneIndex, entryIndex));
  };

  const handleRestore = (entryIndex: number) => {
    applyMutation((b) => restoreArchivedCard(b, entryIndex, 0));
  };

  const handleDeleteArchived = (entryIndex: number) => {
    applyMutation((b) => deleteArchivedCard(b, entryIndex));
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--sat-surface-1,#121110)]">
      {/* Toolbar — always visible, pinned above the scrollable board. */}
      <div className="flex h-8 shrink-0 items-center justify-end border-b border-[var(--sat-layout-border)] px-2">
        <SettingsPanel />
      </div>

      <div className="min-h-0 flex-1">
        <Board
          board={board}
          onToggle={handleToggle}
          onRename={handleRename}
          onAddCard={handleAddCard}
          onArchiveCard={handleArchive}
          onDeleteCard={handleDelete}
          laneWidth={laneWidth}
          hideDates={hideDates}
          hideTags={hideTags}
          dnd={useKanbanDnd({ board, applyMutation })}
        />
      </div>

      {board.archive && board.archive.entries.length > 0 && (
        <ArchivePanel
          archive={board.archive}
          onRestore={handleRestore}
          onDelete={handleDeleteArchived}
        />
      )}
    </div>
  );
});