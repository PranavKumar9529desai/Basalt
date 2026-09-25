/**
 * A board card: shadcn Checkbox (native-status), editable title (block id
 * stripped for display), hover menu (archive/delete), verbatim continuation
 * lines (read-only v1), and the classic `@date` / `@@time` / `#tag` chips
 * (hideDates/hideTags board prefs gate them).
 *
 * Each card is a @dnd-kit sortable item: the dragged card dims in place
 * while the DragOverlay preview floats with the pointer — the card never
 * disappears from the layout. The 5 px PointerSensor threshold keeps
 * clicks/toggles/edits working; the title button is click-to-edit (focus
 * granted via a ref effect — house rule: no `autoFocus` attribute).
 */

import { useEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import type { Card as CardModel } from "../types";
import { transformString } from "../lib/dnd";
import { CardMenu } from "./CardMenu";

export interface CardProps {
  /** Card dnd id (`lib/dnd` `cardId`). */
  id: string;
  card: CardModel;
  onToggle: () => void;
  onRename: (title: string) => void;
  hideDates?: boolean;
  hideTags?: boolean;
  /** Menu actions; when either is provided the hover menu renders. */
  onArchive?: () => void;
  onDelete?: () => void;
}

export function Card({
  id,
  card,
  onToggle,
  onRename,
  hideDates,
  hideTags,
  onArchive,
  onDelete,
}: CardProps) {
  const {
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
    attributes,
    listeners,
  } = useSortable({ id, data: { type: "card" } });

  const done = card.check_char !== " ";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const displayTitle = card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");
  const hasMenu = Boolean(onArchive || onDelete);
  const showChips = !hideDates && (card.metadata.date || card.metadata.time);
  const showTags = !hideTags && card.metadata.tags.length > 0;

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
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={{ transform: transformString(transform), transition }}
      className={cn(
        "cursor-grab rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1,#121110)] px-2.5 py-2 shadow-sm transition-[border-color,box-shadow,opacity] hover:border-[var(--sat-accent-primary)] hover:shadow-md active:cursor-grabbing",
        done && "bg-[var(--sat-surface-2,#171512)]",
        isDragging && "opacity-40 saturate-50",
        isOver && "ring-2 ring-inset ring-[var(--sat-accent-primary)]",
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
            className="min-w-0 flex-1 rounded-xs border-transparent bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-0 text-[13px] text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-0"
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
              "h-auto min-w-0 flex-1 justify-start whitespace-normal break-words rounded-xs px-1 py-0 text-left text-[13px] font-normal leading-snug text-[var(--sat-text-primary)]",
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

        {hasMenu && !editing && (
          <div onPointerDown={(e) => e.stopPropagation()}>
            <CardMenu
              onArchive={onArchive ?? (() => {})}
              onDelete={onDelete ?? (() => {})}
            />
          </div>
        )}
      </div>

      {(showChips || showTags) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-6">
          {!hideDates && card.metadata.date && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[11px] text-[var(--sat-text-secondary)]">
              {card.metadata.date}
            </span>
          )}
          {!hideDates && card.metadata.time && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px text-[11px] text-[var(--sat-text-secondary)]">
              {card.metadata.time}
            </span>
          )}
          {!hideTags &&
            card.metadata.tags.map((tag) => (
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
