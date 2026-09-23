/**
 * Lane header: click-to-rename title (with WIP count chip) + a grip icon as
 * the drag affordance. Editing mirrors Card's title flow: click the title to
 * edit, Enter/blur commits, Escape cancels, focus granted via a ref effect
 * (house rule: no `autoFocus` attribute). Empty or unchanged titles revert
 * without saving.
 */

import { useEffect, useRef, useState } from "react";
import { IconGripVertical } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { cardCount } from "../lib/board";
import type { Lane as LaneModel } from "../types";

export interface ColumnHeaderProps {
  lane: LaneModel;
  laneIndex: number;
  onRenameLane: (laneIndex: number, title: string) => void;
  /** True on first render of a just-created lane: open the editor at once. */
  autoEdit?: boolean;
}

export function ColumnHeader({
  lane,
  laneIndex,
  onRenameLane,
  autoEdit,
}: ColumnHeaderProps) {
  const count = cardCount(lane.entries);
  const limit = lane.wip_limit;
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
          aria-label="Rename lane"
          className="h-7 min-w-0 flex-1 rounded-xs border-transparent bg-[var(--sat-surface-2,#ffffff0d)] px-1 text-[13px] font-medium text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-0"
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
          className="h-7 min-w-0 flex-1 justify-start rounded-xs px-1 text-left text-[13px] font-medium text-[var(--sat-text-primary)]"
        >
          <span className="truncate">{lane.title}</span>
        </Button>
      )}
      <span className="shrink-0 rounded-full bg-[var(--sat-surface-2,#ffffff12)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--sat-text-secondary)]">
        {count}
        {limit != null ? `/${limit}` : ""}
      </span>
      <IconGripVertical
        aria-hidden="true"
        className="h-4 w-4 shrink-0 text-[var(--sat-text-secondary)] opacity-0 transition-opacity group-hover:opacity-100"
      />
    </div>
  );
}
