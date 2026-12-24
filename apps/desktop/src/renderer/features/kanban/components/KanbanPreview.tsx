import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useMemo, useRef } from "react";
import { pickFocus, type PreviewAlign } from "@workspace/views";
import { PreviewFrame, useParsedPreview } from "@workspace/views/react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { Card, Lane } from "../types";
import { displayTitle } from "../lib/board";
import { parseKanbanPreview } from "../lib/parse-preview";
import { CardPreview } from "./CardPreview";

const COMPACT_VIRTUAL_WIDTH = 720;
const COMPACT_MAX_LANES = 3;
const COMPACT_MAX_CARDS_PER_LANE = 5;

export interface KanbanPreviewProps {
  path?: string;
  variant?: "full" | "compact";
  align?: PreviewAlign;
  query?: string;
  matchText?: string;
  /** Raw board markdown, loaded once by the shell (search store). */
  rawContent?: string | null;
}

function laneCards(lane: Lane): Card[] {
  return lane.entries.filter((entry): entry is Card => typeof entry !== "string");
}

function scrollIntoViewIfSupported(el: HTMLElement | null): void {
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/**
 * Board preview for kanban notes in both folder base thumbnails (`compact`)
 * and the search preview (`full`).
 *
 * Renders the board's actual shape through a single lane + `CardPreview`
 * renderer: `compact` uses `PreviewFrame fit="page"` (`virtualWidth={720}`)
 * over a transparent backdrop (ADR-0125), while `full` renders every lane with
 * search highlighting and auto-scrolls the matched lane/card into view.
 */
export function KanbanPreview({
  path,
  variant = "full",
  align,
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
    path ? { path, viewType: "kanban", variant } : undefined,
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

  const focusedLaneRef = useRef<HTMLElement | null>(null);
  const focusedCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (variant !== "full" || !focus) return;
    scrollIntoViewIfSupported(focusedLaneRef.current);
    scrollIntoViewIfSupported(focusedCardRef.current);
  }, [variant, focus]);

  const empty = rawContent != null && rawContent.trim() === "";
  const isCompact = variant === "compact";

  if (error || empty || (board && isCompact && board.lanes.length === 0)) {
    if (isCompact) {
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
    if (isCompact) {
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

  const lanesToRender = isCompact
    ? board.lanes.slice(0, COMPACT_MAX_LANES)
    : board.lanes;
  const hiddenLanesCount = isCompact
    ? Math.max(0, board.lanes.length - COMPACT_MAX_LANES)
    : 0;

  const boardColumns = (
    <div
      className={cn(
        "relative flex min-h-0 flex-1 items-stretch",
        isCompact
          ? "h-full gap-2.5 overflow-hidden p-3"
          : "gap-3 overflow-x-auto pb-1",
      )}
      style={
        isCompact
          ? {
              maskImage: "linear-gradient(to bottom, black 78%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to bottom, black 78%, transparent 100%)",
            }
          : undefined
      }
    >
      {lanesToRender.map((lane, laneIndex) => {
        const cards = laneCards(lane);
        const visibleCards = isCompact
          ? cards.slice(0, COMPACT_MAX_CARDS_PER_LANE)
          : cards;
        const hasFocus = !isCompact && focus?.laneIndex === laneIndex;
        return (
          <section
            key={`${laneIndex}:${lane.heading}`}
            ref={hasFocus ? focusedLaneRef : undefined}
            className={cn(
              "flex flex-col overflow-hidden rounded-lg border bg-[var(--sat-surface-2)]",
              isCompact ? "min-w-0 flex-1" : "h-full w-64 shrink-0",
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
                {query && !isCompact ? (
                  <HighlightedText text={lane.title} query={query} />
                ) : (
                  lane.title
                )}
              </span>
              <span className="shrink-0 rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                {cards.length}
                {lane.wip_limit !== null &&
                  lane.wip_limit > 0 &&
                  `/${lane.wip_limit}`}
              </span>
            </header>

            <div
              className={cn(
                "flex min-h-0 flex-1 flex-col gap-1.5 p-2",
                isCompact
                  ? "overflow-hidden"
                  : "overflow-y-auto overflow-x-hidden no-scrollbar",
              )}
            >
              {cards.length === 0 && (
                <span className="flex h-16 items-center justify-center rounded-md border border-dashed border-[var(--sat-layout-border)] sat-type-micro italic text-[var(--sat-text-muted)]">
                  Empty lane
                </span>
              )}
              {visibleCards.map((card) => {
                const cardKey = card.block_id ?? card.title_raw;
                const isCardFocused =
                  !isCompact && focus?.cardId === `card:${cardKey}`;
                return (
                  <div
                    key={cardKey}
                    ref={isCardFocused ? focusedCardRef : undefined}
                    className={cn(
                      "rounded-lg",
                      isCardFocused && "ring-1 ring-[var(--sat-accent-fill)]",
                    )}
                  >
                    <CardPreview
                      card={card}
                      elevated={false}
                      query={isCompact ? "" : query}
                      maxContinuationLines={2}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {hiddenLanesCount > 0 && (
        <div className="pointer-events-none absolute right-2 top-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-0.5 sat-type-label font-medium tabular-nums text-[var(--sat-text-secondary)] shadow-sm">
          +{hiddenLanesCount}
        </div>
      )}
    </div>
  );

  if (isCompact) {
    return (
      <PreviewFrame
        fit="page"
        variant="compact"
        align={align}
        virtualWidth={COMPACT_VIRTUAL_WIDTH}
        className="bg-transparent"
      >
        {boardColumns}
      </PreviewFrame>
    );
  }

  return (
    <PreviewFrame
      fit="fill"
      variant="full"
      align={align}
      padding="none"
      className="p-3"
    >
      {boardColumns}
    </PreviewFrame>
  );
}
