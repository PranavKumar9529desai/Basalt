import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState, type FC } from "react";
import type { BacklinkEntry } from "../types";
import { LinkIcon } from "@workspace/ui/components/icons";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Separator } from "@workspace/ui/components/ui/separator";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@workspace/ui/components/ui/tooltip";

interface BacklinksViewProps {
  /** Notes that link to the active note, each with its mention lines. */
  backlinks: BacklinkEntry[];
  /** Open a backlinking note, optionally jumping to a mention line. */
  onOpenNote: (path: string, line?: number) => void;
}

/**
 * Right-dock backlinks panel. Mirrors Obsidian's shape: one row per
 * backlinking note, with each mention's excerpt below it. Entries that link
 * only via frontmatter (graph edges with no prose mentions) render a muted
 * hint instead of excerpts. List is virtualized; mentions per entry are
 * capped at 5 by the Rust side, so they render flat.
 */
export const BacklinksView: FC<BacklinksViewProps> = ({
  backlinks,
  onOpenNote,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? backlinks.filter((e) => e.name.toLowerCase().includes(q))
      : backlinks;
  }, [backlinks, filter]);

  // An entry's height: heading (~28px) + one ~24px row per mention + padding.
  const estimateSize = (index: number) =>
    28 + Math.max(1, filtered[index].mentions.length) * 24 + 6;

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize,
    overscan: 6,
    paddingStart: 4,
    paddingEnd: 4,
  });

  return (
    <div className="flex flex-col h-full bg-[var(--sat-surface-2)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <LinkIcon
            size={13}
            className="text-[var(--sat-text-muted)] shrink-0"
          />
          <span className="text-xs font-semibold text-[var(--sat-text-primary)] uppercase tracking-wide">
            Backlinks
          </span>
        </div>
        {backlinks.length > 0 && (
          <Badge
            variant="outline"
            className="px-1.5 text-[11px] font-normal text-[var(--sat-text-muted)] tabular-nums border-[var(--sat-layout-border)]"
          >
            {backlinks.length}
          </Badge>
        )}
      </div>

      {backlinks.length > 1 && (
        <div className="px-2 pb-1.5 shrink-0">
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter backlinks…"
            aria-label="Filter backlinks"
            className="h-7 w-full rounded bg-[var(--sat-surface-1)] px-2 text-xs text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] border border-[var(--sat-layout-border)] focus:outline-hidden focus:border-[var(--sat-accent-primary)]"
          />
        </div>
      )}
      <Separator className="bg-[var(--sat-layout-border)]" />

      {/* List */}
      <div
        ref={parentRef}
        className="flex-1 overflow-auto px-1 py-1"
        data-testid="backlinks-list"
      >
        {backlinks.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 px-4">
            <LinkIcon size={24} className="text-[var(--sat-text-muted)]" />
            <p className="text-xs text-[var(--sat-text-muted)] text-center">
              No notes link here yet.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-3 text-xs text-[var(--sat-text-muted)]">
            No matches for “{filter}”.
          </p>
        ) : (
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vItem) => {
              const entry = filtered[vItem.index];
              return (
                <div
                  key={entry.path}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  <div className="px-1.5 pb-1">
                    {/* Note heading — opens the note itself */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => onOpenNote(entry.path)}
                            className="group flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] h-7"
                          >
                            <span className="truncate flex-1 text-left">
                              {entry.name}
                            </span>
                            <span className="text-[11px] font-normal text-[var(--sat-text-muted)] tabular-nums shrink-0">
                              {entry.mentions.length}
                            </span>
                          </Button>
                        }
                      />
                      <TooltipContent side="right">
                        <span className="break-words">{entry.path}</span>
                      </TooltipContent>
                    </Tooltip>

                    {entry.mentions.length === 0 ? (
                      <p className="border-l border-[var(--sat-layout-border)] ml-3 pl-2 py-0.5 text-[11px] italic text-[var(--sat-text-muted)] leading-5">
                        Linked in frontmatter
                      </p>
                    ) : (
                      <ul className="border-l border-[var(--sat-layout-border)] ml-3 pl-2 my-0.5 space-y-0.5">
                        {entry.mentions.map((m) => (
                          <li key={m.line}>
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() =>
                                      onOpenNote(entry.path, m.line)
                                    }
                                    className="w-full justify-start text-left text-xs font-normal text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] rounded px-1.5 py-0.5 h-6 leading-normal truncate"
                                  >
                                    <span className="truncate">
                                      {m.excerpt}
                                    </span>
                                  </Button>
                                }
                              />
                              <TooltipContent side="right">
                                Line {m.line}
                              </TooltipContent>
                            </Tooltip>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
