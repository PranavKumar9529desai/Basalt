import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import { IconTable, IconTableOff } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";
import type { Card as CardModel, KanbanBoard, Lane } from "../types";

export interface KanbanPreviewProps {
  path: string;
  query?: string;
  matchText?: string;
}

const boardCache = new Map<string, KanbanBoard>();

function getCards(lane: Lane): CardModel[] {
  return lane.entries.filter((e): e is CardModel => typeof e !== "string");
}

function getDisplayTitle(card: CardModel): string {
  return card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");
}

/**
 * Focused Lane preview for Kanban boards rendered inside the search preview pane.
 * Shows the lane containing the match at 100% scale with full card metadata,
 * with a horizontal lane-strip switcher at the top.
 */
export function KanbanPreview({
  path,
  query = "",
  matchText,
}: KanbanPreviewProps) {
  const [board, setBoard] = useState<KanbanBoard | null>(
    () => boardCache.get(path) ?? null,
  );
  const [loading, setLoading] = useState<boolean>(() => !boardCache.has(path));
  const [error, setError] = useState<string | null>(null);
  const [selectedLaneIdx, setSelectedLaneIdx] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    const cached = boardCache.get(path);
    if (cached) {
      setBoard(cached);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      invoke<KanbanBoard>("read_kanban", { path })
        .then((b) => {
          if (cancelled) return;
          boardCache.set(path, b);
          if (boardCache.size > 50) {
            const firstKey = boardCache.keys().next().value;
            if (firstKey) boardCache.delete(firstKey);
          }
          setBoard(b);
          setLoading(false);
        })
        .catch((err) => {
          if (cancelled) return;
          console.error("[KanbanPreview] Failed to read board:", err);
          setError("Failed to load kanban board.");
          setLoading(false);
        });
    }, 50);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path]);

  // Identify which lane and card matches the search query or matchText
  const { matchedLaneIdx, matchedCardId } = useMemo(() => {
    if (!board || board.lanes.length === 0)
      return { matchedLaneIdx: 0, matchedCardId: null };

    const cleanMatch = (matchText || "")
      .replace(/^[-*]\s*\[.\]\s*/, "")
      .trim()
      .toLowerCase();
    const cleanQuery = (query || "").trim().toLowerCase();
    if (!cleanMatch && !cleanQuery)
      return { matchedLaneIdx: 0, matchedCardId: null };

    for (let li = 0; li < board.lanes.length; li++) {
      const lane = board.lanes[li];
      if (
        (cleanMatch && lane.title.toLowerCase().includes(cleanMatch)) ||
        (cleanQuery && lane.title.toLowerCase().includes(cleanQuery))
      ) {
        return { matchedLaneIdx: li, matchedCardId: null };
      }
      const cards = getCards(lane);
      for (const card of cards) {
        const fullCardText = [card.title_raw, ...card.lines]
          .join(" ")
          .toLowerCase();
        if (
          (cleanMatch && fullCardText.includes(cleanMatch)) ||
          (cleanQuery && fullCardText.includes(cleanQuery))
        ) {
          return { matchedLaneIdx: li, matchedCardId: card.title_raw };
        }
      }
    }
    return { matchedLaneIdx: 0, matchedCardId: null };
  }, [board, matchText, query]);

  // Auto-focus the lane containing the match on load
  useEffect(() => {
    if (board && board.lanes.length > 0) {
      setSelectedLaneIdx(matchedLaneIdx);
    }
  }, [board, matchedLaneIdx]);

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconTable className="size-8 animate-pulse opacity-50" />
        <span className="text-xs">Loading board preview…</span>
      </div>
    );
  }

  if (error || !board || board.lanes.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]">
        <IconTableOff className="size-8 opacity-40" />
        <span className="text-xs">
          {error ?? "Empty or invalid kanban board."}
        </span>
      </div>
    );
  }

  const currentLane = board.lanes[selectedLaneIdx] ?? board.lanes[0];
  const currentCards = currentLane ? getCards(currentLane) : [];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)]">
      {/* Header bar */}
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[11px] text-[var(--sat-text-muted)]">
        <div className="flex items-center gap-1.5 font-medium">
          <IconTable size={13} className="text-[var(--sat-accent-primary)]" />
          <span>Kanban Board</span>
        </div>
        <span className="text-[10px] opacity-75">
          {board.lanes.length} lanes
        </span>
      </div>

      {/* Lane switcher tabs */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-1.5 no-scrollbar">
        {board.lanes.map((lane, idx) => {
          const cards = getCards(lane);
          const isSelected = idx === selectedLaneIdx;
          const isMatchLane = idx === matchedLaneIdx && matchedCardId !== null;

          return (
            <Button
              key={`${lane.title}-${idx}`}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedLaneIdx(idx)}
              className={cn(
                "h-6 shrink-0 gap-1.5 rounded px-2 text-[11px] font-normal transition-colors",
                isSelected
                  ? "bg-[var(--sat-surface-2)] font-medium text-[var(--sat-text-primary)] shadow-sm ring-1 ring-[var(--sat-layout-border)]"
                  : "text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-2)]/60 hover:text-[var(--sat-text-primary)]",
              )}
            >
              <span>{lane.title}</span>
              <span className="rounded-full bg-[var(--sat-surface-1)] px-1 py-px text-[9px] tabular-nums text-[var(--sat-text-muted)]">
                {cards.length}
              </span>
              {isMatchLane && (
                <span
                  className="size-1.5 rounded-full bg-[var(--sat-accent-primary)]"
                  title="Contains match"
                />
              )}
            </Button>
          );
        })}
      </div>

      {/* Lane column body */}
      <div className="flex-1 overflow-y-auto p-4 min-h-0">
        <div className="mx-auto max-w-md flex flex-col gap-2">
          <div className="flex items-center justify-between pb-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--sat-text-secondary)]">
              {currentLane.title}
            </span>
            <span className="text-[11px] text-[var(--sat-text-muted)]">
              {currentCards.length}{" "}
              {currentCards.length === 1 ? "card" : "cards"}
            </span>
          </div>

          {currentCards.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--sat-layout-border)] p-6 text-center text-xs text-[var(--sat-text-muted)]">
              No cards in this lane
            </div>
          ) : (
            currentCards.map((card, cIdx) => {
              const done = card.check_char !== " ";
              const isMatch =
                matchedCardId !== null && card.title_raw === matchedCardId;
              const displayTitle = getDisplayTitle(card);

              return (
                <div
                  key={`${card.title_raw}-${cIdx}`}
                  className={cn(
                    "flex flex-col gap-1.5 rounded-lg border p-3 transition-colors",
                    isMatch
                      ? "border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)]/5 shadow-sm ring-1 ring-[var(--sat-accent-primary)]/30"
                      : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 size-3.5 shrink-0 rounded-[4px] border flex items-center justify-center text-[9px]",
                        done
                          ? "border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)] text-white"
                          : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]",
                      )}
                    >
                      {done ? "✓" : null}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 text-xs leading-relaxed text-[var(--sat-text-primary)]",
                        done && "line-through opacity-60",
                      )}
                    >
                      <HighlightedText text={displayTitle} query={query} />
                    </span>
                  </div>

                  {/* Classic metadata tags and dates */}
                  {(card.metadata.tags.length > 0 ||
                    card.metadata.date ||
                    card.metadata.time) && (
                    <div className="flex flex-wrap items-center gap-1 pl-5 pt-0.5">
                      {card.metadata.date && (
                        <span className="rounded bg-[var(--sat-surface-1)] px-1.5 py-0.5 text-[10px] text-[var(--sat-text-muted)]">
                          📅 {card.metadata.date}
                        </span>
                      )}
                      {card.metadata.time && (
                        <span className="rounded bg-[var(--sat-surface-1)] px-1.5 py-0.5 text-[10px] text-[var(--sat-text-muted)]">
                          ⏰ {card.metadata.time}
                        </span>
                      )}
                      {card.metadata.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-[var(--sat-accent-primary)]/10 px-1.5 py-0.5 text-[10px] text-[var(--sat-accent-primary)] font-medium"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Continuation lines */}
                  {card.lines.length > 0 && (
                    <div className="pl-5 text-[11px] text-[var(--sat-text-secondary)] opacity-80 whitespace-pre-line">
                      {card.lines.join("")}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
