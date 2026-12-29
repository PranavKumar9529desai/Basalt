/**
 * Static card and lane preview DOM shared by the drag overlay and the
 * read-only kanban preview surface.
 */
import { createIconSvg } from "@workspace/icons";
import type { Card as CardModel, Lane } from "../../types";
import { cardCount, displayTitle, selectContinuationLines } from "../../lib/board";
import { cx, setHighlightedText } from "./dom";

export interface CardPreviewOptions {
  readonly card: CardModel;
  readonly hideDates?: boolean;
  readonly hideTags?: boolean;
  readonly elevated?: boolean;
  readonly query?: string;
  readonly maxContinuationLines?: number;
}

export function createCardPreviewElement(
  options: CardPreviewOptions,
): HTMLDivElement {
  const {
    card,
    hideDates = false,
    hideTags = false,
    elevated = true,
    query = "",
    maxContinuationLines = 0,
  } = options;
  const done = card.check_char !== " ";
  const title = displayTitle(card);
  const showChips = !hideDates && (card.metadata.date || card.metadata.time);
  const showTags = !hideTags && card.metadata.tags.length > 0;
  const { visible: continuationLines, hiddenCount } = selectContinuationLines(
    card.lines,
    query,
    maxContinuationLines,
  );

  const root = document.createElement("div");
  root.className = cx(
    "rounded-[8px] border px-2.5 py-2",
    elevated
      ? "w-full border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-lg)]"
      : "w-full border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-1)]",
    done && !elevated && "opacity-75",
  );

  const row = document.createElement("div");
  row.className = "flex items-start gap-2";

  const indicator = document.createElement("span");
  indicator.setAttribute("aria-hidden", "true");
  indicator.className = cx(
    "mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border",
    done
      ? "border-[var(--sat-layout-border)] bg-[var(--sat-wash-active)] text-[var(--sat-text-muted)]"
      : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
  );
  if (done) {
    const check = createIconSvg("check", {
      size: 10,
      stroke: 2,
      className: "h-2.5 w-2.5",
    });
    if (check) indicator.appendChild(check);
  }

  const titleEl = document.createElement("span");
  titleEl.className = cx(
    "min-w-0 flex-1 sat-type-body font-normal leading-snug text-[var(--sat-text-primary)]",
    done && "line-through text-[var(--sat-text-secondary)]",
  );
  setHighlightedText(titleEl, title, query);
  if (hiddenCount > 0) {
    const more = document.createElement("span");
    more.className = "ml-1 sat-type-label text-[var(--sat-text-secondary)]";
    more.textContent = `+${hiddenCount}`;
    titleEl.appendChild(more);
  }
  row.append(indicator, titleEl);
  root.appendChild(row);

  if (continuationLines.length > 0) {
    const linesEl = document.createElement("div");
    linesEl.className = "mt-1 space-y-0.5 pl-[22px]";
    for (let index = 0; index < continuationLines.length; index += 1) {
      const line = continuationLines[index]!;
      const lineEl = document.createElement("p");
      lineEl.className =
        "truncate sat-type-micro text-[var(--sat-text-secondary)]";
      setHighlightedText(lineEl, line, query);
      linesEl.appendChild(lineEl);
    }
    root.appendChild(linesEl);
  }

  if (showChips || showTags) {
    const chips = document.createElement("div");
    chips.className = "mt-1.5 flex flex-wrap items-center gap-1 pl-[22px]";
    if (!hideDates && card.metadata.date) {
      const date = document.createElement("span");
      date.className =
        "rounded-[4px] bg-[var(--sat-wash-hover)] px-1.5 py-px sat-type-label text-[var(--sat-text-muted)]";
      date.textContent = card.metadata.date;
      chips.appendChild(date);
    }
    if (!hideDates && card.metadata.time) {
      const time = document.createElement("span");
      time.className =
        "rounded-[4px] bg-[var(--sat-wash-hover)] px-1.5 py-px sat-type-label text-[var(--sat-text-muted)]";
      time.textContent = card.metadata.time;
      chips.appendChild(time);
    }
    if (!hideTags) {
      for (const tag of card.metadata.tags) {
        const tagEl = document.createElement("span");
        tagEl.className =
          "rounded-[4px] bg-[var(--sat-wash-hover)] px-1.5 py-px sat-type-label text-[var(--sat-text-secondary)]";
        tagEl.textContent = `#${tag}`;
        chips.appendChild(tagEl);
      }
    }
    root.appendChild(chips);
  }

  return root;
}

export function createLanePreviewElement(lane: Lane): HTMLDivElement {
  const root = document.createElement("div");
  root.className =
    "w-72 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-3 shadow-[var(--sat-shadow-lg)]";
  const row = document.createElement("div");
  row.className = "flex items-center gap-2";
  const title = document.createElement("span");
  title.className =
    "min-w-0 flex-1 truncate sat-type-body font-medium text-[var(--sat-text-primary)]";
  title.textContent = lane.title;
  const count = document.createElement("span");
  count.className =
    "shrink-0 rounded-full bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-label tabular-nums text-[var(--sat-text-secondary)]";
  count.textContent = String(cardCount(lane.entries));
  row.append(title, count);
  root.appendChild(row);
  return root;
}
