import { useRef, useState } from "react";
import { label } from "@workspace/utils";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
} from "@workspace/ui/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { ViewHistoryEntry, ViewLeafHistory } from "../types/view-props";

export interface LeafHistoryControlsProps {
  leaf: ViewLeafHistory;
}

interface HistoryJumpEntry {
  actualIndex: number;
  title: string;
  path: string;
}

function entryLabel(
  entry: ViewHistoryEntry,
  fallback: string,
): { title: string; path: string } {
  const path = entry.path ?? "";
  const title = entry.title ?? (path ? label(path) || path : fallback);
  return { title, path };
}

function HistoryNavButton({
  leaf,
  direction,
  canNavigate,
  entries,
  emptyLabel,
}: {
  leaf: ViewLeafHistory;
  direction: "back" | "forward";
  canNavigate: boolean;
  entries: HistoryJumpEntry[];
  emptyLabel: string;
}) {
  "use no memo";
  const [menuOpen, setMenuOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const ariaLabel = direction === "back" ? "Back" : "Forward";
  const tooltip = canNavigate
    ? `${ariaLabel} (${entries[0]?.title ?? emptyLabel})`
    : ariaLabel;

  return (
    <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              ref={buttonRef}
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={ariaLabel}
              disabled={!canNavigate}
              onClick={() => {
                if (!canNavigate) return;
                if (direction === "back") leaf.goBack();
                else leaf.goForward();
              }}
              onContextMenu={(event) => {
                if (entries.length === 0) return;
                event.preventDefault();
                event.stopPropagation();
                setMenuOpen(true);
              }}
              className={cn(
                "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                !canNavigate && "pointer-events-none opacity-40",
              )}
            >
              <Icon
                name={direction === "back" ? "chevron-left" : "chevron-right"}
                size={14}
              />
            </Button>
          }
        />
        <TooltipContent side="bottom">
          <span>{tooltip}</span>
        </TooltipContent>
      </Tooltip>
      {menuOpen && (
        <ContextMenuContent
          anchor={buttonRef.current ?? undefined}
          side="bottom"
          align="start"
          className="max-w-xs p-1"
        >
          {entries.map((entry) => (
            <ContextMenuItem
              key={`${entry.path}-${entry.actualIndex}`}
              onClick={() => {
                leaf.goToHistory(entry.actualIndex);
                setMenuOpen(false);
              }}
              className="flex flex-col items-start gap-0.5"
            >
              <span className="max-w-full truncate sat-type-compact font-medium">
                {entry.title}
              </span>
              {entry.path && (
                <span className="max-w-full truncate sat-type-micro text-[var(--sat-text-muted)]">
                  {entry.path}
                </span>
              )}
            </ContextMenuItem>
          ))}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}

/**
 * The one back/forward chrome shared by pane headers and folder toolbars.
 * It reads and drives the hosting leaf directly, so an inactive split or
 * folder toolbar navigates its own leaf.
 */
export function LeafHistoryControls({ leaf }: LeafHistoryControlsProps) {
  "use no memo";
  const snap = leaf.getHistorySnapshot();
  const fallback = leaf.getTitle();
  const canGoBack = snap.index > 0;
  const canGoForward =
    snap.index >= 0 && snap.index < snap.entries.length - 1;
  const previousEntries = snap.entries
    .slice(0, Math.max(0, snap.index))
    .map((entry, actualIndex) => ({
      actualIndex,
      ...entryLabel(entry, fallback),
    }))
    .reverse();
  const forwardEntries = snap.entries
    .slice(snap.index + 1)
    .map((entry, idx) => ({
      actualIndex: snap.index + 1 + idx,
      ...entryLabel(entry, fallback),
    }));

  return (
    <div className="flex shrink-0 items-center gap-1">
      <HistoryNavButton
        leaf={leaf}
        direction="back"
        canNavigate={canGoBack}
        entries={previousEntries}
        emptyLabel="Previous note"
      />
      <HistoryNavButton
        leaf={leaf}
        direction="forward"
        canNavigate={canGoForward}
        entries={forwardEntries}
        emptyLabel="Next note"
      />
    </div>
  );
}
