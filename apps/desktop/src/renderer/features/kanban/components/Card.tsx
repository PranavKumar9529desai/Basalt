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
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import type { Card as CardModel } from "../types";
import { transformString } from "../lib/dnd";
import { displayTitle } from "../lib/board";

export interface CardProps {
  /** Card dnd id (`lib/dnd` `cardId`). */
  id: string;
  card: CardModel;
  onToggle: () => void;
  onRename: (title: string) => void;
  hideDates?: boolean;
  hideTags?: boolean;
  /** Opens the board's single lifted menu anchored at the trigger. */
  onOpenMenu?: (anchor: HTMLElement) => void;
}

export function Card({
  id,
  card,
  onToggle,
  onRename,
  hideDates,
  hideTags,
  onOpenMenu,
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
  const cancelledRef = useRef(false);
  const cardTitle = displayTitle(card);
  const showChips = !hideDates && (card.metadata.date || card.metadata.time);
  const showTags = !hideTags && card.metadata.tags.length > 0;

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = (nextValue: string) => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    const title = nextValue.trim();
    setEditing(false);
    if (title && title !== cardTitle) onRename(title);
  };

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={{ transform: transformString(transform), transition }}
      className={cn(
        "group/card cursor-grab rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2.5 py-2 shadow-sm transition-[border-color,box-shadow,opacity] hover:border-[var(--sat-accent-fill)] hover:shadow-md active:cursor-grabbing",
        done && "bg-[var(--sat-surface-2)]",
        isDragging && "opacity-40 saturate-50",
        isOver && "ring-2 ring-inset ring-[var(--sat-accent-fill)]",
      )}
    >
      <div className="flex items-start gap-2">
        <Checkbox.Root
          checked={done}
          onCheckedChange={() => onToggle()}
          aria-label={`${done ? "Mark incomplete" : "Mark complete"} "${cardTitle}"`}
          className="mt-0.5"
        >
          <Checkbox.Indicator />
        </Checkbox.Root>

        {editing ? (
          <form
            className="flex min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              commit(inputRef.current?.value ?? draft);
            }}
          >
            <Input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  cancelledRef.current = true;
                  setEditing(false);
                }
              }}
              onBlur={(e) => commit(e.currentTarget.value)}
              aria-label={`Rename card "${cardTitle}"`}
              className="min-w-0 flex-1 rounded-xs border-transparent bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-0 sat-type-body text-[var(--sat-text-primary)] outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)]"
            />
            <Button
              type="submit"
              tabIndex={-1}
              className="sr-only"
              aria-label={`Confirm rename of card "${cardTitle}"`}
            >
              Confirm
            </Button>
          </form>
        ) : (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              cancelledRef.current = false;
              setDraft(cardTitle);
              setEditing(true);
            }}
            className={cn(
              "h-auto min-w-0 flex-1 justify-start whitespace-normal break-words rounded-xs px-1 py-0 text-left sat-type-body font-normal leading-snug text-[var(--sat-text-primary)]",
              done && "line-through text-[var(--sat-text-secondary)]",
            )}
          >
            {cardTitle}
            {card.lines.length > 0 && (
              <span className="ml-1 sat-type-label text-[var(--sat-text-secondary)]">
                +{card.lines.length}
              </span>
            )}
          </Button>
        )}

        {onOpenMenu && !editing && (
          <div onPointerDown={(e) => e.stopPropagation()}>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-haspopup="menu"
              aria-label={
                cardTitle ? `Card actions for "${cardTitle}"` : "Card actions"
              }
              onClick={(event) => onOpenMenu(event.currentTarget)}
              className="opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100"
            >
              <Icon name="dots" className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {(showChips || showTags) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-6">
          {!hideDates && card.metadata.date && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]">
              {card.metadata.date}
            </span>
          )}
          {!hideDates && card.metadata.time && (
            <span className="rounded bg-[var(--sat-surface-2,#ffffff0d)] px-1 py-px sat-type-label text-[var(--sat-text-secondary)]">
              {card.metadata.time}
            </span>
          )}
          {!hideTags &&
            card.metadata.tags.map((tag) => (
              <span
                key={tag}
                className="rounded bg-[var(--sat-accent-fill)]/10 px-1 py-px sat-type-label text-[var(--sat-accent-primary)]"
              >
                #{tag}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}
