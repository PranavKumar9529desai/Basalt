import { Icon } from "@workspace/ui/components/icons";
import { useVirtualizer } from "@tanstack/react-virtual";
import { dirname, stemOf } from "@workspace/ui";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { useMemo, useRef } from "react";

interface TagNotesListProps {
  notes: string[];
  onOpen: (path: string) => void;
}

/** Notes behind one tag scope (or none), virtualized like the tag tree. */
export function TagNotesList({ notes, onOpen }: TagNotesListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: notes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 8,
  });

  // Extension-free stems are the label, matching the file tree.
  // `Car Fleet.md` and `Car Fleet 1.md` stay distinct; `a/Note.md` and
  // `b/Note.md` collide, so their folders disambiguate the rows.
  const ambiguous = useMemo(() => {
    const seen = new Map<string, number>();
    for (const path of notes) {
      const name = stemOf(path);
      seen.set(name, (seen.get(name) ?? 0) + 1);
    }
    return new Set([...seen].filter(([, count]) => count > 1).map(([name]) => name));
  }, [notes]);

  if (notes.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 pb-8 text-center">
        <p className="sat-type-compact text-[var(--sat-text-muted)]">No notes here.</p>
      </div>
    );
  }

  return (
    <div ref={parentRef} className="flex-1 overflow-auto px-2 py-1.5">
      <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
        {rowVirtualizer.getVirtualItems().map((item) => {
          const path = notes[item.index];
          const name = stemOf(path);
          const folder = dirname(path);
          return (
            <div
              key={path}
              role="treeitem"
              tabIndex={0}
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
                height: 26,
                transform: `translateY(${item.start}px)`,
              }}
              className="group flex cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-md)] px-1.5 sat-type-body text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-surface-3)]"
            >
              <Icon name="file-text"
                size={12}
                stroke={1.75}
                className="shrink-0 text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-secondary)]"
              />
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      className="min-w-0 flex-1 truncate"
                      style={{ opacity: ambiguous.has(name) ? 1 : undefined }}
                    >
                      {name}
                    </span>
                  }
                />
                <TooltipContent side="bottom">{path}</TooltipContent>
              </Tooltip>
              {ambiguous.has(name) && folder && (
                <span className="max-w-[45%] shrink-0 truncate sat-type-micro text-[var(--sat-text-faint)]">
                  {folder}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
