/**
 * One lane column: header (drag handle), cards (raw lines render as
 * separators), and the add-card input. Card entry indices are passed as-is
 * to the mutation layer, so raw lines keep their byte positions.
 *
 * DnD surfaces: `data-kanban-lane` for pointer-target resolution and the
 * card drop-line rendered before the indicated entry (or at the lane's end
 * when the indicator points past the last entry).
 */

import { Fragment } from "react";
import { cn } from "@workspace/ui/lib/utils";
import type { Lane as LaneModel } from "../types";
import type { CardDragHandlers, DropIndicator, LaneDragHandlers } from "../lib/dnd";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import { ColumnHeader } from "./ColumnHeader";

export interface LaneProps {
  laneIndex: number;
  lane: LaneModel;
  onToggle: (entryIndex: number) => void;
  onRename: (entryIndex: number, title: string) => void;
  onAddCard: (title: string) => void;
  onArchiveCard: (entryIndex: number) => void;
  onDeleteCard: (entryIndex: number) => void;
  /** DnD — attached to every card / the column header. */
  cardHandlers: (entryIndex: number) => CardDragHandlers;
  laneHeaderHandlers?: LaneDragHandlers;
  indicator: DropIndicator | null;
  /** Entry (in this lane) that is being dragged — dims that one card. */
  draggingEntry: number | null;
  /** Board display prefs forwarded to each card. */
  hideDates: boolean;
  hideTags: boolean;
  laneWidth: number;
}

export function Lane({
  laneIndex,
  lane,
  onToggle,
  onRename,
  onAddCard,
  onArchiveCard,
  onDeleteCard,
  cardHandlers,
  laneHeaderHandlers,
  indicator,
  draggingEntry,
  hideDates,
  hideTags,
  laneWidth,
}: LaneProps) {
  const showLineBefore = (entryIndex: number) =>
    indicator?.kind === "card" &&
    indicator.laneIndex === laneIndex &&
    indicator.entryIndex === entryIndex;

  const showLineAfterAll =
    indicator?.kind === "card" &&
    indicator.laneIndex === laneIndex &&
    indicator.entryIndex >= lane.entries.length;

  return (
    <section
      data-kanban-lane={laneIndex}
      aria-label={lane.title}
      style={{ width: laneWidth }}
      className={cn(
        "flex h-full shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1,#121110)]",
        laneWidth !== 280 && "w-full",
      )}
    >
      <ColumnHeader lane={lane} dragHandlers={laneHeaderHandlers} />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <div className="flex flex-col gap-1.5">
          {lane.entries.map((entry, entryIndex) => (
            <Fragment key={entryIndex}>
              {showLineBefore(entryIndex) && <DropLine />}
              {typeof entry === "string" ? (
                <div className="h-1.5" aria-hidden="true" />
              ) : (
                <Card
                  card={entry}
                  laneIndex={laneIndex}
                  entryIndex={entryIndex}
                  dragging={draggingEntry === entryIndex}
                  dragHandlers={cardHandlers(entryIndex)}
                  hideDates={hideDates}
                  hideTags={hideTags}
                  onToggle={() => onToggle(entryIndex)}
                  onRename={(title) => onRename(entryIndex, title)}
                  onArchive={() => onArchiveCard(entryIndex)}
                  onDelete={() => onDeleteCard(entryIndex)}
                />
              )}
            </Fragment>
          ))}
          {showLineAfterAll && <DropLine />}
        </div>
      </div>
      <AddCardInput onAdd={onAddCard} />
    </section>
  );
}

/** The accent insertion line; never intercepts pointer for DnD resolution. */
function DropLine() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none h-0.5 rounded-full bg-[var(--sat-accent-primary)]"
    />
  );
}