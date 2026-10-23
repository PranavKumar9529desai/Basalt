import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import { IconLayoutKanban, IconTableOff } from "@tabler/icons-react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { Card, KanbanBoard, Lane } from "../types";
import { displayTitle } from "../lib/board";
import { CardPreview } from "./CardPreview";

export interface KanbanPreviewProps {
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
  query = "",
  matchText,
  rawContent,
}: KanbanPreviewProps) {
  const [board, setBoard] = useState<KanbanBoard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (rawContent === undefined) return;
    if (rawContent === null || rawContent.trim() === "") {
      setError("Empty board.");
      return;
    }
    let cancelled = false;
    invoke<KanbanBoard>("parse_kanban_content", { content: rawContent })
      .then((parsed) => {
        if (cancelled) return;
        setBoard(parsed);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError("Failed to read kanban board.");
      });
    return () => {
      cancelled = true;
    };
  }, [rawContent]);

  const focus = useMemo(() => {
    if (!board) return null;
    const target = (matchText || "").trim().toLowerCase();
    const q = query.trim().toLowerCase();
    const cards = board.lanes.flatMap((lane) =>
      laneCards(lane).map((card) => ({ lane, card })),
    );
    if (!target && !q) return cards[0] ?? null;
    const label = (card: Card) => displayTitle(card).toLowerCase();
    return (
      cards.find(({ card }) => {
        const text = label(card);
        return (
          (target.length > 0 && (text === target || text.includes(target))) ||
          (q.length > 0 && (text === q || text.includes(q)))
        );
      }) ??
      cards[0] ??
      null
    );
  }, [board, matchText, query]);

  if (error) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconTableOff className="size-8 opacity-40" />
        <span className="text-xs">{error}</span>
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconLayoutKanban className="size-8 animate-pulse opacity-50" />
        <span className="text-xs">Loading board preview…</span>
      </div>
    );
  }

  const cardTotal = board.lanes.reduce(
    (sum, lane) => sum + laneCards(lane).length,
    0,
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[11px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-1.5 font-medium">
          <IconLayoutKanban
            size={13}
            className="text-[var(--sat-accent-primary)]"
          />
          <span>Kanban Board</span>
        </div>
        <span className="text-[10px] opacity-75">
          {board.lanes.length} {board.lanes.length === 1 ? "lane" : "lanes"} ·{" "}
          {cardTotal} {cardTotal === 1 ? "card" : "cards"}
        </span>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 min-h-0">
        <div className="flex h-full items-start gap-3">
          {board.lanes.map((lane) => {
            const cards = laneCards(lane);
            const hasFocus = focus?.lane === lane;
            return (
              <section
                key={lane.title + lane.heading}
                className="flex h-full w-64 shrink-0 flex-col gap-1.5"
              >
                <header
                  className={cn(
                    "flex items-center justify-between rounded px-1.5 py-1 text-[11px]",
                    hasFocus
                      ? "bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)]"
                      : "text-[var(--sat-text-secondary)]",
                  )}
                >
                  <span className="truncate font-medium">
                    <HighlightedText text={lane.title} query={query} />
                  </span>
                  <span className="shrink-0 tabular-nums opacity-70">
                    {cards.length}
                    {lane.wip_limit !== null && `/${lane.wip_limit}`}
                  </span>
                </header>

                <div className="flex flex-col gap-1.5 overflow-y-auto pb-2 no-scrollbar">
                  {cards.length === 0 && (
                    <span className="px-1.5 text-[11px] italic text-[var(--sat-text-muted)]">
                      Empty lane
                    </span>
                  )}
                  {cards.map((card) => (
                    <div
                      key={card.block_id ?? card.title_raw}
                      className={cn(
                        "rounded-lg",
                        focus?.card === card &&
                          "ring-1 ring-[var(--sat-accent-primary)]",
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
    </div>
  );
}
