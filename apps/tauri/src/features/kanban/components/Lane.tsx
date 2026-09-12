/**
 * One lane column: header, cards (raw lines render as separators), and the
 * add-card input. Card entry indices are passed as-is to the mutation
 * layer, so raw lines keep their byte positions in the file.
 */

import type { Lane as LaneModel } from "../types";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import { ColumnHeader } from "./ColumnHeader";
export interface LaneProps {
  lane: LaneModel;
  onToggle: (entryIndex: number) => void;
  onRename: (entryIndex: number, title: string) => void;
  onAddCard: (title: string) => void;
}

export function Lane({
  lane,
  onToggle,
  onRename,
  onAddCard,
}: LaneProps) {
  return (
    <section
      aria-label={lane.title}
      className="flex h-full w-[280px] shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1,#121110)]"
    >
      <ColumnHeader lane={lane} />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <div className="flex flex-col gap-1.5">
          {lane.entries.map((entry, entryIndex) =>
            typeof entry === "string" ? (
              /* Verbatim blank/stray line between cards — spacing separator */
              <div key={`raw-${entryIndex}`} className="h-1.5" aria-hidden="true" />
            ) : (
              <Card
                key={entryIndex}
                card={entry}
                onToggle={() => onToggle(entryIndex)}
                onRename={(title) => onRename(entryIndex, title)}
              />
            ),
          )}
        </div>
      </div>
      <AddCardInput onAdd={onAddCard} />
    </section>
  );
}