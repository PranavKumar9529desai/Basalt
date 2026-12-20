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

function entryLabel(
  entry: ViewHistoryEntry,
  fallback: string,
): { title: string; path: string } {
  const path = entry.path ?? "";
  const title =
    entry.title ?? (path ? label(path) || path : fallback);
  return { title, path };
}

/**
 * The one back/forward chrome shared by pane headers and folder toolbars.
 * It reads and drives the hosting leaf directly, so an inactive split or
 * folder toolbar navigates its own leaf.
 */
export function LeafHistoryControls({ leaf }: LeafHistoryControlsProps) {
  "use no memo";
  const [backMenuOpen, setBackMenuOpen] = useState(false);
  const [forwardMenuOpen, setForwardMenuOpen] = useState(false);
  const backBtnRef = useRef<HTMLButtonElement>(null);
  const forwardBtnRef = useRef<HTMLButtonElement>(null);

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
      <ContextMenu open={backMenuOpen} onOpenChange={setBackMenuOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                ref={backBtnRef}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Back"
                disabled={!canGoBack}
                onClick={() => {
                  if (canGoBack) leaf.goBack();
                }}
                onContextMenu={(e) => {
                  if (previousEntries.length > 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    setBackMenuOpen(true);
                  }
                }}
                className={cn(
                  "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                  !canGoBack && "pointer-events-none opacity-40",
                )}
              >
                <Icon name="chevron-left" size={14} />
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>
              {canGoBack
                ? `Back (${previousEntries[0]?.title ?? "Previous note"})`
                : "Back"}
            </span>
          </TooltipContent>
        </Tooltip>
        {backMenuOpen && (
          <ContextMenuContent
            anchor={backBtnRef.current ?? undefined}
            side="bottom"
            align="start"
            className="max-w-xs p-1"
          >
            {previousEntries.map((entry) => (
              <ContextMenuItem
                key={`${entry.path}-${entry.actualIndex}`}
                onClick={() => {
                  leaf.goToHistory(entry.actualIndex);
                  setBackMenuOpen(false);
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

      <ContextMenu open={forwardMenuOpen} onOpenChange={setForwardMenuOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                ref={forwardBtnRef}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Forward"
                disabled={!canGoForward}
                onClick={() => {
                  if (canGoForward) leaf.goForward();
                }}
                onContextMenu={(e) => {
                  if (forwardEntries.length > 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    setForwardMenuOpen(true);
                  }
                }}
                className={cn(
                  "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
                  !canGoForward && "pointer-events-none opacity-40",
                )}
              >
                <Icon name="chevron-right" size={14} />
              </Button>
            }
          />
          <TooltipContent side="bottom">
            <span>
              {canGoForward
                ? `Forward (${forwardEntries[0]?.title ?? "Next note"})`
                : "Forward"}
            </span>
          </TooltipContent>
        </Tooltip>
        {forwardMenuOpen && (
          <ContextMenuContent
            anchor={forwardBtnRef.current ?? undefined}
            side="bottom"
            align="start"
            className="max-w-xs p-1"
          >
            {forwardEntries.map((entry) => (
              <ContextMenuItem
                key={`${entry.path}-${entry.actualIndex}`}
                onClick={() => {
                  leaf.goToHistory(entry.actualIndex);
                  setForwardMenuOpen(false);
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
    </div>
  );
}
