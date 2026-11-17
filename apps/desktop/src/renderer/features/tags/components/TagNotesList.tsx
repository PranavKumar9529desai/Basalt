import { useVirtualizer } from "@tanstack/react-virtual";
import { IconFileText } from "@tabler/icons-react";
import { basename } from "@workspace/ui";
import { useRef } from "react";

interface TagNotesListProps {
  label: string;
  notes: string[];
  onOpen: (path: string) => void;
}

/** Notes carrying one tag (or none), virtualized like the tree. */
export function TagNotesList({ label, notes, onOpen }: TagNotesListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: notes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 8,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3 pt-2 pb-1 shrink-0">
        <span className="min-w-0 truncate sat-type-compact text-[var(--sat-text-primary)]">
          {label}
        </span>
        <span className="ml-auto shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
          {notes.length}
        </span>
      </div>
      <div ref={parentRef} className="flex-1 overflow-auto px-3 py-1">
        {notes.length === 0 ? (
          <p className="px-1 py-3 sat-type-compact text-[var(--sat-text-muted)]">
            No notes here.
          </p>
        ) : (
          <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
            {rowVirtualizer.getVirtualItems().map((item) => {
              const path = notes[item.index];
              return (
                <div
                  key={path}
                  role="treeitem"
                  tabIndex={0}
                  title={path}
                  onClick={() => onOpen(path)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen(path);
                    }
                  }}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${item.start}px)`,
                  }}
                  className="flex h-[26px] cursor-pointer items-center gap-2 rounded-md px-1 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
                >
                  <IconFileText size={12} stroke={1.75} className="shrink-0 text-[var(--sat-text-muted)]" />
                  <span className="truncate">{basename(path)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
