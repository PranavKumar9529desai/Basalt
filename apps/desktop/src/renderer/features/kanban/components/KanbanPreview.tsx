import { Icon } from "@workspace/ui/components/icons";
import { useMemo } from "react";
import { pickFocus, useParsedPreview } from "@workspace/views";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { Card, Lane } from "../types";
import { displayTitle } from "../lib/board";
import { parseKanbanPreview } from "../lib/parse-preview";
import { CardPreview } from "./CardPreview";

export interface KanbanPreviewProps {
  variant?: "full" | "compact";
  query?: string;
  matchText?: string;
  /** Raw board markdown, loaded once by the shell (search store). */
  rawContent?: string | null;
}

function laneCards(lane: Lane): Card[] {
  return lane.entries.filter((entry): entry is Card => typeof entry !== "string");
}

/**
 * Board preview for kanban notes in the search pane.
 *
 * Renders the board's actual shape — every lane as a column, every card through
 * the leaf's own `CardPreview` — instead of a single lane at 100% behind a pill
 * switcher. Read-only by composition: no DnD contexts, no inputs, no menu
 * actions, and no save path (the board is parsed from text the shell already
 * read, through the same Rust parser the leaf uses).
 */
export function KanbanPreview({
  variant = "full",
  query = "",
  matchText,
  rawContent,
}: KanbanPreviewProps) {
  const {
    value: board,
    error,
  } = useParsedPreview(
    rawContent,
    parseKanbanPreview,
    "Failed to read kanban board.",
  );

  // The index stores lane titles, card titles and every continuation line, so
  // each of those is a candidate field. A lane hit focuses the lane; a card hit
  // focuses the card.
  const focus = useMemo(() => {
    if (!board) return null;
    const focusId = pickFocus(
      board.lanes.flatMap((lane, laneIndex) => [
        { id: `lane:${laneIndex}`, fields: [lane.title] },
        ...laneCards(lane).map((card) => ({
          id: `card:${card.block_id ?? card.title_raw}`,
          fields: [card.title_raw, displayTitle(card), ...card.lines],
        })),
      ]),
      { matchText, query },
    );
    if (!focusId) return null;
    const laneIndex = board.lanes.findIndex((lane, index) =>
      focusId === `lane:${index}`
        ? true
        : laneCards(lane).some(
            (card) => focusId === `card:${card.block_id ?? card.title_raw}`,
          ),
    );
    return {
      laneIndex,
      cardId: focusId.startsWith("card:") ? focusId : null,
    };
  }, [board, matchText, query]);

  const empty = rawContent != null && rawContent.trim() === "";

  if (error || empty) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]">
          <Icon name="table-off" className="size-6 opacity-40" />
          <span className="sat-type-micro">Empty board</span>
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="table-off" className="size-8 opacity-40" />
        <span className="sat-type-compact">{error ?? "Empty board."}</span>
      </div>
    );
  }

  if (!board) {
    if (variant === "compact") {
      return (
        <div className="flex h-full w-full items-center justify-center p-3 text-[var(--sat-text-muted)]">
          <Icon name="layout-kanban" className="size-6 animate-pulse opacity-40" />
        </div>
      );
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <Icon name="layout-kanban" className="size-8 animate-pulse opacity-50" />
        <span className="sat-type-compact">Loading board preview…</span>
      </div>
    );
  }

  if (variant === "compact") {
    const visibleLanes = board.lanes.slice(0, 3);
    if (visibleLanes.length === 0) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]">
          <Icon name="table-off" className="size-6 opacity-40" />
          <span className="sat-type-micro">Empty board</span>
        </div>
      );
    }
    return (
      <div className="flex h-full w-full items-stretch gap-1.5 overflow-hidden p-2">
        {visibleLanes.map((lane, laneIndex) => {
          const cards = laneCards(lane);
          return (
            <section
              key={`${laneIndex}:${lane.heading}`}
              className="flex min-w-0 flex-1 flex-col overflow-hidden rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]"
            >
              <header className="flex shrink-0 items-center justify-between gap-1 border-b border-[var(--sat-layout-border)] px-1.5 py-1 sat-type-micro">
                <span className="min-w-0 truncate font-semibold text-[var(--sat-text-secondary)]">
                  {lane.title}
                </span>
                <span className="shrink-0 tabular-nums text-[var(--sat-text-muted)]">
                  {cards.length}
                </span>
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1">
                {cards.slice(0, 4).map((card) => (
                  <div
                    key={card.block_id ?? card.title_raw}
                    className="truncate rounded-sm border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-primary)]"
                  >
                    {displayTitle(card)}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden p-3">
      <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto pb-1">
        {board.lanes.map((lane, laneIndex) => {
          const cards = laneCards(lane);
          const hasFocus = focus?.laneIndex === laneIndex;
          return (
            <section
              key={`${laneIndex}:${lane.heading}`}
              className={cn(
                "flex h-full w-64 shrink-0 flex-col overflow-hidden rounded-lg border bg-[var(--sat-surface-2)]",
                hasFocus
                  ? "border-[var(--sat-accent-fill)]/50"
                  : "border-[var(--sat-layout-border)]",
              )}
            >
              {/* Column chrome is the board's only grammar: a bordered lane
                  with a header and its own scroll, so lanes read as columns. */}
              <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] px-2.5 py-1.5 sat-type-label">
                <span
                  className={cn(
                    "min-w-0 truncate font-semibold",
                    hasFocus
                      ? "text-[var(--sat-text-primary)]"
                      : "text-[var(--sat-text-secondary)]",
                  )}
                >
                  <HighlightedText text={lane.title} query={query} />
                </span>
                <span className="shrink-0 rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                  {cards.length}
                  {lane.wip_limit !== null &&
                    lane.wip_limit > 0 &&
                    `/${lane.wip_limit}`}
                </span>
              </header>

              <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-hidden p-2 no-scrollbar">
                {cards.length === 0 && (
                  <span className="flex h-16 items-center justify-center rounded-md border border-dashed border-[var(--sat-layout-border)] sat-type-micro italic text-[var(--sat-text-muted)]">
                    Empty lane
                  </span>
                )}
                {cards.map((card) => (
                  <div
                    key={card.block_id ?? card.title_raw}
                    className={cn(
                      "rounded-lg",
                      focus?.cardId ===
                        `card:${card.block_id ?? card.title_raw}` &&
                        "ring-1 ring-[var(--sat-accent-fill)]",
                    )}
                  >
                    <CardPreview card={card} elevated={false} />
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
