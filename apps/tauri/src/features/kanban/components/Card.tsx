/**
 * A board card: shadcn Checkbox (native-status), editable title (block id
 * stripped for display), verbatim continuation lines (read-only v1), and the
 * classic `@date` / `@@time` / `#tag` chips parsed by basalt-kanban.
 *
 * The title sits inside a shadcn Button so the whole line is click-to-edit;
 * focus is granted via a ref effect (house rule: no `autoFocus` attribute).
 * The root carries the `data-kanban-card` / `data-lane` / `data-entry`
 * attributes the DnD resolver reads at pointermove.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import type { CardDragHandlers } from "../lib/dnd";
import type { Card as CardModel } from "../types";

export interface CardProps {
  card: CardModel;
  /** Lane/entry indices drive the DOM attributes the DnD resolver reads. */
  laneIndex: number;
  entryIndex: number;
  onToggle: () => void;
  onRename: (title: string) => void;
  /** True while this card is the one being dragged (visual dim only). */
  dragging?: boolean;
  dragHandlers?: CardDragHandlers;
}

export function Card({
  card,
  laneIndex,
  entryIndex,
  onToggle,
  onRename,
  dragging,
  dragHandlers,
}: CardProps) {
  const done = card.check_char !== " ";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const displayTitle = card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    const title = draft.trim();
    setEditing(false);
    if (title && title !== displayTitle) onRename(title);
  };

  return (
    <div
      data-kanban-card=""
      data-lane={laneIndex}
      data-entry={entryIndex}
      {...(dragHandlers ?? {})}
      className={cn(
        "group rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1,#121110)] px-2.5 py-2 transition-colors hover:border-[var(--sat-accent-primary)]",
        done && "opacity-70",
        dragging && "opacity-40 saturate-50",
      )}
    >
      <div className="flex items-start gap-2">
        <Checkbox.Root
          checked={done}
          onCheckedChange={() => onToggle()}
          aria-label={done ? "Mark incomplete" : "Mark complete"}
          className="mt-0.5"
        >
          <Checkbox.Indicator />
        </Checkbox.Root>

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
            className="min-w-0 flex-1 rounded-sm border-transparent bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-0 text-[13px] text-[var(--sat-text-primary)] outline-none focus-visible:ring-0"
          />
        ) : (
          <Button
            type="button"
            variant="sat-ghost"
            onClick={() => {
              setDraft(displayTitle);
              setEditing(true);
            }}
            className={cn(
              "h-auto min-w-0 flex-1 justify-start rounded-sm px-1 py-0 text-left text-[13px] font-normal leading-snug text-[var(--sat-text-primary)]",
              done && "line-through text-[var(--sat-text-secondary)]",
            )}
          >
            {displayTitle}
            {card.lines.length > 0 && (
              <span className="ml-1 text-[11px] text-[var(--sat-text-secondary)]">
                +{card.lines.length}
              </span>
            )}
          </Button>
        )}
      </div>

      {(card.metadata.date || card.metadata.time || card.metadata.tags.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-6">
          {card.metadata.date && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[11px] text-[var(--sat-text-secondary)]">
              {card.metadata.date}
            </span>
          )}
          {card.metadata.time && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[11px] text-[var(--sat-text-secondary)]">
              {card.metadata.time}
            </span>
          )}
          {card.metadata.tags.map((tag) => (
            <span
              key={tag}
              className="rounded bg-[var(--sat-accent-primary,#2563eb)]/10 px-1 py-px text-[11px] text-[var(--sat-accent-primary,#2563eb)]"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}