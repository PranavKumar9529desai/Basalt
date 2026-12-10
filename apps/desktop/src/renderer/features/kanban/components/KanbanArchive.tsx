/**
 * Collapsible archive section (ADR-042 §2.8) (ADR-042 §2.8): renders the board's `Archive`
 * section entries with Restore (back to the first lane) and Delete
 * (permanent). Raw lines inside the archive render as separators.
 */

import { Icon } from "@workspace/ui/components/icons";
import { useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import { cardCount, displayTitle } from "../lib/board";
import type { Archive as ArchiveModel } from "../types";

export interface KanbanArchiveProps {
  archive: ArchiveModel;
  onRestore: (entryIndex: number) => void;
  onDelete: (entryIndex: number) => void;
}

export function KanbanArchive({
  archive,
  onRestore,
  onDelete,
}: KanbanArchiveProps) {
  const [open, setOpen] = useState(false);
  const count = cardCount(archive.entries);

  return (
    <div className="shrink-0 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]">
      <Button
        type="button"
        variant="ghost"
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-full justify-start gap-1.5 rounded-none px-3 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
      >
        <Icon name="archive" className="h-3.5 w-3.5" />
        Archive
        <span className="ml-auto flex items-center gap-1">
          <span className="rounded-full bg-[var(--sat-surface-2,#ffffff12)] px-1.5 py-0.5 sat-type-label tabular-nums">
            {count}
          </span>
          <Icon name="chevron-down"
            className={cn(
              "h-3.5 w-3.5 transition-transform",
              open && "rotate-180",
            )}
          />
        </span>
      </Button>

      {open && (
        <div className="flex max-h-40 flex-col gap-1 overflow-y-auto border-t border-[var(--sat-layout-border)] px-2 py-2">
          {archive.entries.map((entry, entryIndex) =>
            typeof entry === "string" ? (
              <div
                key={`raw-${entryIndex}`}
                className="h-1"
                aria-hidden="true"
              />
            ) : (
              <div
                key={entryIndex}
                data-kanban-card=""
                data-lane="-1"
                data-entry={entryIndex}
                className="flex items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2,#ffffff0d)] px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate sat-type-body text-[var(--sat-text-secondary)] line-through">
                  {displayTitle(entry)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Restore card "${displayTitle(entry)}"`}
                  onClick={() => onRestore(entryIndex)}
                >
                  <Icon name="archive" className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete card "${displayTitle(entry)}" permanently`}
                  data-agent-confirm={`Deletes the archived card "${displayTitle(entry)}" permanently`}
                  className="text-[var(--sat-state-danger)]"
                  onClick={() => onDelete(entryIndex)}
                >
                  <Icon name="trash" className="h-3.5 w-3.5" />
                </Button>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
