/**
 * Pure board mutations (ADR-042 §2.3: DnD-agnostic mutation layer).
 *
 * Every function returns a NEW board — components commit through the
 * autosave hook, which serializes via the byte `save_kanban` endpoint; nothing here touches
 * IPC or the DOM. Only card-shaped entries are mutated; raw lines (blanks,
 * stray prose) keep their position.
 *
 * All card operations address cards by ENTRY index (index into
 * `lane.entries`), which is what the UI and DnD layer already hold.
 */

import type { Archive, Card, KanbanBoard, Lane, LaneEntry } from "../types";

/** The card at an entry index, or null for a raw line. */
export function cardAt(entries: LaneEntry[], entryIndex: number): Card | null {
  const entry = entries[entryIndex];
  return typeof entry === "string" ? null : entry;
}

/** True when the entry index holds a card. */
function isCardEntry(entries: LaneEntry[], entryIndex: number): boolean {
  return cardAt(entries, entryIndex) !== null;
}

/** Count of cards in an entries list (raw lines excluded). */
export function cardCount(entries: LaneEntry[]): number {
  let n = 0;
  for (const entry of entries) {
    if (typeof entry !== "string") n += 1;
  }
  return n;
}

/**
 * Entry index at which a card of the given 0-based CARD order should be
 * inserted: the entry of the card that will follow it (raw lines keep
 * position), or `entries.length` to append. `skipEntryIndex` excludes the
 * card itself — used for same-lane moves, where entry indices are measured
 * in the ORIGINAL list and `moveCard` adjusts for the removal.
 */
export function insertionEntryIndex(
  entries: LaneEntry[],
  cardOrder: number,
  skipEntryIndex = -1,
): number {
  let seen = 0;
  for (let i = 0; i < entries.length; i += 1) {
    if (i === skipEntryIndex) continue;
    if (typeof entries[i] === "string") continue;
    if (seen === cardOrder) return i;
    seen += 1;
  }
  return entries.length;
}

/**
 * Plugin-compatible block id (`uid(7)`): 7 chars of `[a-z0-9]`. Written back
 * on the card's first line exactly like the plugin (`^` + id).
 */
function generateBlockId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 7; i += 1) {
    id += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return id;
}

/** Create a new unchecked card with a generated block id. */
export function createCard(title: string): Card {
  const blockId = generateBlockId();
  return {
    prefix: "- [ ] ",
    check_char: " ",
    title_raw: `${title} ^${blockId}`,
    block_id: blockId,
    metadata: { date: null, time: null, tags: [] },
    lines: [],
  };
}

/** Replace the card's display title, keeping its block id on the line. */
export function updateCardTitle(
  board: KanbanBoard,
  laneIndex: number,
  entryIndex: number,
  title: string,
): KanbanBoard {
  return updateCard(board, laneIndex, entryIndex, (card) => {
    const blockSuffix = card.block_id ? ` ^${card.block_id}` : "";
    const clean = title.trimEnd();
    return { ...card, title_raw: clean + blockSuffix };
  });
}

/** Insert a card into a lane — appended after raw lines by default, or
 * prepended ahead of every entry (board pref `newCardPosition`). */

export function addCard(
  board: KanbanBoard,
  laneIndex: number,
  card: Card,
  position: "append" | "prepend" = "append",
): KanbanBoard {
  return mapBoard(board, (lanes) =>
    lanes.map((lane, li) => {
      if (li !== laneIndex) return lane;
      const entries =
        position === "prepend"
          ? [card, ...lane.entries]
          : [...lane.entries, card];
      return { ...lane, entries };
    }),
  );
}

/** Toggle a card between `[ ]` (open) and `[x]` (done). */
export function toggleCard(
  board: KanbanBoard,
  laneIndex: number,
  entryIndex: number,
): KanbanBoard {
  return updateCard(board, laneIndex, entryIndex, (card) => {
    const next = card.check_char === " " ? "x" : " ";
    // `prefix` is `<marker> [<c>]<space?>` — the check char sits at index
    // 3 (`- [ ] `, `* [x] `, `1. [ ] `), so rewrite only that position.
    return {
      ...card,
      check_char: next,
      prefix: card.prefix.slice(0, 3) + next + card.prefix.slice(4),
    };
  });
}

/** Remove the card at an entry index (raw lines keep their position). */
export function displayTitle(card: Card): string {
  return card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");
}

export function removeCard(
  board: KanbanBoard,
  laneIndex: number,
  entryIndex: number,
): KanbanBoard {
  return mapBoard(board, (lanes) =>
    lanes.map((lane, li) => {
      if (li !== laneIndex) return lane;
      return {
        ...lane,
        entries: lane.entries.filter((_, ei) => ei !== entryIndex),
      };
    }),
  );
}

/**
 * Move a card from one lane/entry to a target lane entry position — the
 * single mutation DnD uses for sort-in-lane, cross-lane move, and archive.
 * Raw lines travel with neither source nor target positions: the source card
 * is removed from its lane, the destination lane inserts a fresh card entry
 * (raw line separators in the destination are left in place).
 */
export function moveCard(
  board: KanbanBoard,
  fromLaneIndex: number,
  fromEntryIndex: number,
  toLaneIndex: number,
  toEntryIndex: number,
): KanbanBoard {
  const source = board.lanes[fromLaneIndex];
  const card = cardAt(source.entries, fromEntryIndex);
  if (!card) return board; // not a card — nothing to move

  return mapBoard(board, (lanes) =>
    lanes.map((lane, li) => {
      if (li === fromLaneIndex && li === toLaneIndex) {
        // Same lane: remove the source, then insert before the target entry
        // (target index measured in the post-removal list when it was after
        // the source).
        let entries = lane.entries.filter((_, ei) => ei !== fromEntryIndex);
        const insertAt =
          toEntryIndex > fromEntryIndex ? toEntryIndex - 1 : toEntryIndex;
        entries = [
          ...entries.slice(0, insertAt),
          card,
          ...entries.slice(insertAt),
        ];
        return { ...lane, entries };
      }
      if (li === fromLaneIndex) {
        return {
          ...lane,
          entries: lane.entries.filter((_, ei) => ei !== fromEntryIndex),
        };
      }
      if (li === toLaneIndex) {
        return {
          ...lane,
          entries: [
            ...lane.entries.slice(0, toEntryIndex),
            card,
            ...lane.entries.slice(toEntryIndex),
          ],
        };
      }
      return lane;
    }),
  );
}

function updateCard(
  board: KanbanBoard,
  laneIndex: number,
  entryIndex: number,
  update: (card: Card) => Card,
): KanbanBoard {
  const lane = board.lanes[laneIndex];
  if (!lane || !isCardEntry(lane.entries, entryIndex)) return board;
  return mapBoard(board, (lanes) =>
    lanes.map((lane, li) => {
      if (li !== laneIndex) return lane;
      return {
        ...lane,
        entries: lane.entries.map((entry, ei) => {
          if (ei !== entryIndex || typeof entry === "string") return entry;
          return update(entry);
        }),
      };
    }),
  );
}

/** Rebuild a lane heading from its title + WIP limit (`## Title (n)\n`). */
function laneHeading(title: string, wipLimit: number | null): string {
  return `## ${title}${wipLimit != null ? ` (${wipLimit})` : ""}\n`;
}

/**
 * Rename a lane: single-line titles only (newlines stripped), empty or
 * unchanged titles return the board untouched (no save). Rebuilds the
 * verbatim heading so the `(n)` WIP suffix survives the rename.
 */
export function renameLane(
  board: KanbanBoard,
  laneIndex: number,
  title: string,
): KanbanBoard {
  const clean = title.replace(/\r?\n/g, " ").trim();
  const lane = board.lanes[laneIndex];
  if (!lane || !clean || clean === lane.title) return board;
  return mapBoard(board, (lanes) =>
    lanes.map((l, li) =>
      li !== laneIndex
        ? l
        : { ...l, title: clean, heading: laneHeading(clean, l.wip_limit) },
    ),
  );
}

/** Append an empty lane; blank titles fall back to "New lane". */
export function addLane(board: KanbanBoard, title = "New lane"): KanbanBoard {
  const clean = title.replace(/\r?\n/g, " ").trim() || "New lane";
  const lane: Lane = {
    heading: laneHeading(clean, null),
    title: clean,
    wip_limit: null,
    should_mark_complete: false,
    collapsed: false,
    prelude: [],
    entries: [],
  };
  return { ...board, lanes: [...board.lanes, lane] };
}

/** Reorder lanes: move the lane at `from` to position `to` (both 0-based). */
export function moveLane(
  board: KanbanBoard,
  from: number,
  to: number,
): KanbanBoard {
  if (from === to) return board;
  const lanes = [...board.lanes];
  const [lane] = lanes.splice(from, 1);
  lanes.splice(to, 0, lane);
  return { ...board, lanes };
}

/** True when the lane is one of the three default lanes. */
export function isDefaultLane(title: string): boolean {
  const normalized = title.trim().toLowerCase();
  return (
    normalized === "to do" ||
    normalized === "in progress" ||
    normalized === "done"
  );
}

/**
 * Remove a lane by index. Default lanes ("To Do", "In Progress", "Done") cannot
 * be removed — returns the board unchanged. Cards in the removed lane are
 * archived; raw lines are dropped (same semantics as `archiveCard` per-entry).
 */
export function removeLane(board: KanbanBoard, laneIndex: number): KanbanBoard {
  const lane = board.lanes[laneIndex];
  if (!lane) return board;
  if (isDefaultLane(lane.title)) return board;

  const cards: Card[] = [];
  for (const entry of lane.entries) {
    if (typeof entry !== "string") cards.push(entry);
  }

  const lanes = board.lanes.filter((_, i) => i !== laneIndex);

  if (cards.length === 0) {
    return { ...board, lanes };
  }

  const archive: Archive = board.archive ?? {
    marker: "***\n",
    prelude: [],
    heading: "## Archive\n",
    entries: [],
  };

  return {
    ...board,
    lanes,
    archive: { ...archive, entries: [...archive.entries, ...cards] },
  };
}

// --- Archive (ADR-042 §2.8: restore/delete in the archive panel) ---

/** Move a card from its lane to the archive (keeps the archive heading). */
export function archiveCard(
  board: KanbanBoard,
  laneIndex: number,
  entryIndex: number,
): KanbanBoard {
  const card = cardAt(board.lanes[laneIndex]?.entries ?? [], entryIndex);
  if (!card) return board;
  const lanes = board.lanes.map((lane, li) =>
    li === laneIndex
      ? { ...lane, entries: lane.entries.filter((_, ei) => ei !== entryIndex) }
      : lane,
  );
  const archive: Archive = board.archive ?? {
    marker: "***\n",
    prelude: [],
    heading: "## Archive\n",
    entries: [],
  };
  return {
    ...board,
    lanes,
    archive: { ...archive, entries: [...archive.entries, card] },
  };
}

/** Remove an archived card (permanent — no restore path). */
export function deleteArchivedCard(
  board: KanbanBoard,
  entryIndex: number,
): KanbanBoard {
  if (!board.archive) return board;
  return {
    ...board,
    archive: {
      ...board.archive,
      entries: board.archive.entries.filter((_, ei) => ei !== entryIndex),
    },
  };
}

/** Move an archived card back into a lane's end (default: the first lane). */
export function restoreArchivedCard(
  board: KanbanBoard,
  entryIndex: number,
  toLaneIndex = 0,
): KanbanBoard {
  if (!board.archive) return board;
  const card = cardAt(board.archive.entries, entryIndex);
  if (!card) return board;
  const lanes = board.lanes.map((lane, li) =>
    li === toLaneIndex ? { ...lane, entries: [...lane.entries, card] } : lane,
  );
  return {
    ...board,
    lanes,
    archive: {
      ...board.archive,
      entries: board.archive.entries.filter((_, ei) => ei !== entryIndex),
    },
  };
}
function mapBoard(
  board: KanbanBoard,
  mapLanes: (lanes: Lane[]) => Lane[],
): KanbanBoard {
  return { ...board, lanes: mapLanes(board.lanes) };
}

/** Select up to `maxLines` non-empty continuation lines, prioritizing matches for `query`. */
export function selectContinuationLines(
  lines: string[],
  query: string,
  maxLines: number,
): { visible: string[]; hiddenCount: number } {
  if (maxLines <= 0 || lines.length === 0) {
    return { visible: [], hiddenCount: lines.length };
  }
  const trimmed = lines.map((line) => line.trim()).filter(Boolean);
  if (trimmed.length === 0) {
    return { visible: [], hiddenCount: 0 };
  }
  const needle = query.trim().toLowerCase();
  const ordered = needle
    ? [
        ...trimmed.filter((line) => line.toLowerCase().includes(needle)),
        ...trimmed.filter((line) => !line.toLowerCase().includes(needle)),
      ]
    : trimmed;
  const visible = ordered.slice(0, maxLines);
  return { visible, hiddenCount: Math.max(0, trimmed.length - visible.length) };
}
