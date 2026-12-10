/**
 * Lane header: click-to-rename title (with WIP count chip) + a grip icon as
 * the drag affordance + a dropdown menu with lane actions. Editing mirrors
 * Card's title flow: click the title to edit, Enter/blur commits, Escape
 * cancels, focus granted via a ref effect (house rule: no `autoFocus`
 * attribute). Empty or unchanged titles revert without saving.
 */

import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { cardCount, isDefaultLane } from "../lib/board";
import type { Lane as LaneModel } from "../types";

export interface ColumnHeaderProps {
  lane: LaneModel;
  laneIndex: number;
  onRenameLane: (laneIndex: number, title: string) => void;
  onRemoveLane: () => void;
  /** True on first render of a just-created lane: open the editor at once. */
  autoEdit?: boolean;
}

export function ColumnHeader({
  lane,
  laneIndex,
  onRenameLane,
  onRemoveLane,
  autoEdit,
}: ColumnHeaderProps) {
  const count = cardCount(lane.entries);
  const limit = lane.wip_limit;
  const isDefault = isDefaultLane(lane.title);
  const [editing, setEditing] = useState(autoEdit ?? false);
  const [draft, setDraft] = useState(lane.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    const title = draft.trim();
    setEditing(false);
    if (title && title !== lane.title) onRenameLane(laneIndex, title);
  };

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--sat-layout-border)] px-2">
      {editing ? (
        <Input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          onBlur={commit}
          aria-label={`Rename lane "${lane.title}"`}
          className="h-7 min-w-0 flex-1 rounded-xs border-transparent bg-[var(--sat-surface-2,#ffffff0d)] px-1 sat-type-body font-medium text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)]"
        />
      ) : (
        <Button
          type="button"
          variant="sat-ghost"
          title={lane.title}
          onClick={() => {
            setDraft(lane.title);
            setEditing(true);
          }}
          className="h-7 min-w-0 flex-1 justify-start rounded-xs px-1 text-left sat-type-body font-medium text-[var(--sat-text-primary)]"
        >
          <span className="truncate">{lane.title}</span>
        </Button>
      )}
      <span className="shrink-0 rounded-full bg-[var(--sat-surface-2,#ffffff12)] px-1.5 py-0.5 sat-type-label tabular-nums text-[var(--sat-text-secondary)]">
        {count}
        {limit != null ? `/${limit}` : ""}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Lane actions for "${lane.title}"`}
            >
              <Icon name="grip-vertical" className="h-4 w-4" />
            </Button>
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            variant="destructive"
            data-agent-confirm={`Deletes the "${lane.title}" lane; its ${count} card(s) move to the archive`}
            onClick={onRemoveLane}
            className={
              isDefault
                ? "text-[var(--sat-text-secondary)] opacity-50 cursor-not-allowed"
                : undefined
            }
            disabled={isDefault}
          >
            <Icon name="trash" className="h-3.5 w-3.5" />
            Delete lane
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
