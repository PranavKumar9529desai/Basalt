/**
 * Native kanban preview: parses raw board markdown through the view endpoint
 * with stale-result cancellation, then renders the compact page frame or the
 * full search-preview surface with focus rings and query highlighting.
 */
import type { PreviewAlign } from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { emitPreviewEvent, pickFocus } from "@workspace/ui/components/preview";
import type { Card as CardModel, KanbanBoard, Lane } from "../../types";
import { displayTitle } from "../../lib/board";
import { parseKanbanPreview } from "../../lib/parse-preview";
import { appendIcon, cx, setHighlightedText } from "./dom";
import { createCardPreviewElement } from "./previews";

const COMPACT_VIRTUAL_WIDTH = 720;
const COMPACT_MAX_LANES = 3;
const COMPACT_MAX_CARDS_PER_LANE = 5;
const ERROR_MESSAGE = "Failed to read kanban board.";

export interface KanbanPreviewProps {
  path?: string;
  variant?: "full" | "compact";
  align?: PreviewAlign;
  query?: string;
  matchText?: string;
  /** Raw board markdown, loaded once by the shell (search store). */
  rawContent?: string | null;
  /** Host-injected endpoint table for preview parsing. */
  endpoints?: EndpointTables;
}

export interface KanbanPreviewHandle {
  readonly element: HTMLDivElement;
  update(options: KanbanPreviewProps): void;
  destroy(): void;
}

function laneCards(lane: Lane): CardModel[] {
  return lane.entries.filter(
    (entry): entry is CardModel => typeof entry !== "string",
  );
}

function scrollIntoViewIfSupported(el: HTMLElement | null): void {
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

interface FocusState {
  readonly laneIndex: number;
  readonly cardId: string | null;
}

function computeFocus(
  board: KanbanBoard,
  matchText: string | undefined,
  query: string | undefined,
): FocusState | null {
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
}

function renderEmptyOrError(isCompact: boolean, error: string | null): HTMLElement {
  if (isCompact) {
    const el = document.createElement("div");
    el.className =
      "flex h-full w-full flex-col items-center justify-center gap-1.5 p-3 text-[var(--sat-text-faint)]";
    appendIcon(el, "table-off", { size: 24, className: "size-6 opacity-40" });
    const label = document.createElement("span");
    label.className = "sat-type-micro";
    label.textContent = "Empty board";
    el.appendChild(label);
    return el;
  }
  const el = document.createElement("div");
  el.className =
    "flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]";
  appendIcon(el, "table-off", { size: 32, className: "size-8 opacity-40" });
  const label = document.createElement("span");
  label.className = "sat-type-compact";
  label.textContent = error ?? "Empty board.";
  el.appendChild(label);
  return el;
}

function renderLoading(isCompact: boolean): HTMLElement {
  if (isCompact) {
    const el = document.createElement("div");
    el.className =
      "flex h-full w-full items-center justify-center p-3 text-[var(--sat-text-muted)]";
    appendIcon(el, "layout-kanban", {
      size: 24,
      className: "size-6 animate-pulse opacity-40",
    });
    return el;
  }
  const el = document.createElement("div");
  el.className =
    "flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-[var(--sat-text-muted)]";
  appendIcon(el, "layout-kanban", {
    size: 32,
    className: "size-8 animate-pulse opacity-50",
  });
  const label = document.createElement("span");
  label.className = "sat-type-compact";
  label.textContent = "Loading board preview…";
  el.appendChild(label);
  return el;
}

interface ColumnRefs {
  readonly focusedLane: HTMLElement | null;
  readonly focusedCard: HTMLElement | null;
}

function buildColumns(
  board: KanbanBoard,
  options: KanbanPreviewProps,
  isCompact: boolean,
): { element: HTMLDivElement; refs: ColumnRefs } {
  const query = options.query ?? "";
  const focus = computeFocus(board, options.matchText, options.query);
  const columns = document.createElement("div");
  columns.className = cx(
    "relative flex min-h-0 flex-1 items-stretch",
    isCompact
      ? "h-full gap-2.5 overflow-hidden p-3"
      : "gap-3 overflow-x-auto pb-1",
  );
  if (isCompact) {
    const mask = "linear-gradient(to bottom, black 78%, transparent 100%)";
    columns.style.setProperty("mask-image", mask);
    columns.style.setProperty("-webkit-mask-image", mask);
  }

  let focusedLane: HTMLElement | null = null;
  let focusedCard: HTMLElement | null = null;
  const lanesToRender = isCompact
    ? board.lanes.slice(0, COMPACT_MAX_LANES)
    : board.lanes;

  lanesToRender.forEach((lane, laneIndex) => {
    const cards = laneCards(lane);
    const visibleCards = isCompact
      ? cards.slice(0, COMPACT_MAX_CARDS_PER_LANE)
      : cards;
    const hasFocus = !isCompact && focus?.laneIndex === laneIndex;

    const section = document.createElement("section");
    section.className = cx(
      "flex flex-col overflow-hidden rounded-lg border bg-[var(--sat-surface-2)]",
      isCompact ? "min-w-0 flex-1" : "h-full w-64 shrink-0",
      hasFocus
        ? "border-[var(--sat-accent-fill)]/50"
        : "border-[var(--sat-layout-border)]",
    );

    const header = document.createElement("header");
    header.className =
      "flex shrink-0 items-center justify-between gap-2 border-b border-[var(--sat-layout-border)] px-2.5 py-1.5 sat-type-label";
    const title = document.createElement("span");
    title.className = cx(
      "min-w-0 truncate font-semibold",
      hasFocus
        ? "text-[var(--sat-text-primary)]"
        : "text-[var(--sat-text-secondary)]",
    );
    if (query && !isCompact) {
      setHighlightedText(title, lane.title, query);
    } else {
      title.textContent = lane.title;
    }
    const count = document.createElement("span");
    count.className =
      "shrink-0 rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
    const wipSuffix =
      lane.wip_limit !== null && lane.wip_limit > 0 ? `/${lane.wip_limit}` : "";
    count.textContent = `${cards.length}${wipSuffix}`;
    header.append(title, count);
    section.appendChild(header);

    const body = document.createElement("div");
    body.className = cx(
      "flex min-h-0 flex-1 flex-col gap-1.5 p-2",
      isCompact
        ? "overflow-hidden"
        : "overflow-y-auto overflow-x-hidden no-scrollbar",
    );
    if (cards.length === 0) {
      const emptyLane = document.createElement("span");
      emptyLane.className =
        "flex h-16 items-center justify-center rounded-md border border-dashed border-[var(--sat-layout-border)] sat-type-micro italic text-[var(--sat-text-muted)]";
      emptyLane.textContent = "Empty lane";
      body.appendChild(emptyLane);
    }
    for (const card of visibleCards) {
      const cardKey = card.block_id ?? card.title_raw;
      const isCardFocused =
        !isCompact && focus?.cardId === `card:${cardKey}`;
      const cardWrap = document.createElement("div");
      cardWrap.className = cx(
        "rounded-lg",
        isCardFocused && "ring-1 ring-[var(--sat-accent-fill)]",
      );
      cardWrap.appendChild(
        createCardPreviewElement({
          card,
          elevated: false,
          query: isCompact ? "" : query,
          maxContinuationLines: 2,
        }),
      );
      if (isCardFocused) focusedCard = cardWrap;
      body.appendChild(cardWrap);
    }
    section.appendChild(body);
    if (hasFocus) focusedLane = section;
    columns.appendChild(section);
  });

  const hiddenLanesCount = isCompact
    ? Math.max(0, board.lanes.length - COMPACT_MAX_LANES)
    : 0;
  if (hiddenLanesCount > 0) {
    const badge = document.createElement("div");
    badge.className =
      "pointer-events-none absolute right-2 top-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-0.5 sat-type-label font-medium tabular-nums text-[var(--sat-text-secondary)] shadow-sm";
    badge.textContent = `+${hiddenLanesCount}`;
    columns.appendChild(badge);
  }

  return { element: columns, refs: { focusedLane, focusedCard } };
}

export function mountKanbanPreview(
  containerEl: HTMLElement,
  initial: KanbanPreviewProps,
): KanbanPreviewHandle {
  let current: KanbanPreviewProps = { ...initial };
  let board: KanbanBoard | null = null;
  let error: string | null = null;
  let parseSeq = 0;
  let hasInput = false;
  let lastRawContent: string | null | undefined = undefined;
  let destroyed = false;
  let observer: ResizeObserver | null = null;
  let compactScaled: HTMLElement | null = null;
  let measured: { width: number; height: number } | null = null;

  const root = document.createElement("div");
  root.className = "h-full w-full";

  const teardownGeometry = () => {
    observer?.disconnect();
    observer = null;
    compactScaled = null;
    measured = null;
  };

  const buildCompactFrame = (
    columns: HTMLDivElement,
    align: PreviewAlign | undefined,
  ): HTMLElement => {
    const frame = document.createElement("div");
    frame.className = "relative h-full w-full overflow-hidden bg-transparent";
    frame.setAttribute("data-preview-frame", "page");
    frame.setAttribute("data-preview-align", align ?? "top");

    const scaled = document.createElement("div");
    scaled.setAttribute("data-scaled-preview", "true");
    scaled.className = "pointer-events-none select-none overflow-hidden";
    scaled.appendChild(columns);
    frame.appendChild(scaled);
    compactScaled = scaled;

    const applyGeometry = () => {
      if (!compactScaled) return;
      const effectiveWidth = Math.max(80, (measured?.width ?? 220) - 2);
      const scale = effectiveWidth / COMPACT_VIRTUAL_WIDTH;
      const virtualHeight = measured?.height
        ? Math.max(240, Math.ceil(measured.height / scale))
        : Math.max(480, Math.ceil((effectiveWidth * 1.2) / scale));
      compactScaled.style.width = `${COMPACT_VIRTUAL_WIDTH}px`;
      compactScaled.style.height = `${virtualHeight}px`;
      compactScaled.style.transform = `scale(${scale})`;
      compactScaled.style.transformOrigin = "top left";
    };

    const updateMeasure = (width: number, height: number) => {
      const nextWidth = Math.round(width);
      const nextHeight = Math.round(height);
      if (nextWidth <= 0 || nextHeight <= 0) return;
      if (
        measured &&
        measured.width === nextWidth &&
        measured.height === nextHeight
      ) {
        return;
      }
      measured = { width: nextWidth, height: nextHeight };
      applyGeometry();
    };

    applyGeometry();
    if (typeof ResizeObserver !== "undefined") {
      const style = getComputedStyle(frame);
      const padX =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0);
      const padY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0);
      const rect = frame.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        updateMeasure(
          Math.max(0, rect.width - padX),
          Math.max(0, rect.height - padY),
        );
      }
      observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        updateMeasure(entry.contentRect.width, entry.contentRect.height);
      });
      observer.observe(frame);
    }
    return frame;
  };

  const buildFillFrame = (
    columns: HTMLDivElement,
    align: PreviewAlign | undefined,
  ): HTMLElement => {
    const resolvedAlign = align ?? "top";
    const frame = document.createElement("div");
    frame.className = cx(
      "relative flex h-full w-full flex-col overflow-hidden p-3",
      resolvedAlign === "center" ? "justify-center" : "justify-start",
    );
    frame.setAttribute("data-preview-frame", "fill");
    frame.setAttribute("data-preview-align", resolvedAlign);
    frame.appendChild(columns);
    return frame;
  };

  const render = () => {
    if (destroyed) return;
    teardownGeometry();
    const options = current;
    const isCompact = (options.variant ?? "full") === "compact";
    const rawContent = options.rawContent;
    const empty = rawContent != null && rawContent.trim() === "";

    if (error || empty || (board && isCompact && board.lanes.length === 0)) {
      root.replaceChildren(renderEmptyOrError(isCompact, error));
      return;
    }
    if (!board) {
      root.replaceChildren(renderLoading(isCompact));
      return;
    }

    const { element: columns, refs } = buildColumns(board, options, isCompact);
    const frame = isCompact
      ? buildCompactFrame(columns, options.align)
      : buildFillFrame(columns, options.align);
    root.replaceChildren(frame);

    if (!isCompact) {
      scrollIntoViewIfSupported(refs.focusedLane);
      scrollIntoViewIfSupported(refs.focusedCard);
    }
  };

  const startParse = (rawContent: string | null | undefined) => {
    const seq = ++parseSeq;
    board = null;
    error = null;
    if (
      rawContent === undefined ||
      rawContent === null ||
      rawContent.trim() === ""
    ) {
      return;
    }
    const trace = current.path
      ? {
          path: current.path,
          viewType: "kanban",
          variant: current.variant ?? "full",
        }
      : null;
    const startedAt = performance.now();
    const bytes = rawContent.length;
    const endpoints = current.endpoints;
    if (!endpoints) {
      error = ERROR_MESSAGE;
      render();
      return;
    }
    parseKanbanPreview(rawContent, endpoints)
      .then((value) => {
        if (destroyed || seq !== parseSeq) return;
        if (trace) {
          emitPreviewEvent({
            stage: "parse",
            path: trace.path,
            viewType: trace.viewType,
            variant: trace.variant,
            cached: false,
            durationMs: performance.now() - startedAt,
            bytes,
          });
          emitPreviewEvent({
            stage: "settled",
            path: trace.path,
            viewType: trace.viewType,
            variant: trace.variant,
          });
        }
        board = value;
        error = null;
        render();
      })
      .catch(() => {
        if (destroyed || seq !== parseSeq) return;
        if (trace) {
          emitPreviewEvent({
            stage: "settled",
            path: trace.path,
            viewType: trace.viewType,
            variant: trace.variant,
            reason: "error",
          });
        }
        board = null;
        error = ERROR_MESSAGE;
        render();
      });
  };

  const update = (next: KanbanPreviewProps) => {
    if (destroyed) return;
    current = { ...next };
    const rawContent = current.rawContent;
    if (!hasInput || rawContent !== lastRawContent) {
      hasInput = true;
      lastRawContent = rawContent;
      startParse(rawContent);
    }
    render();
  };

  containerEl.replaceChildren(root);
  update(initial);

  return {
    element: root,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      parseSeq += 1;
      teardownGeometry();
      root.remove();
    },
  };
}
