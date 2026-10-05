/**
 * Pure board mutations (ADR-050 §2.3) — the DnD-agnostic layer committed
 * through `save_kanban`. Every mutation must return a NEW board (immutably)
 * and address cards by ENTRY index so raw separator lines keep position.
 */

import { describe, expect, it } from "vitest";
import {
  addCard,
  addLane,
  archiveCard,
  cardAt,
  cardCount,
  createCard,
  deleteArchivedCard,
  insertionEntryIndex,
  isDefaultLane,
  moveCard,
  moveLane,
  removeCard,
  removeLane,
  renameLane,
  restoreArchivedCard,
  toggleCard,
  updateCardTitle,
} from "./board";
import type { Card, KanbanBoard, LaneEntry } from "../types";

/** Mirror of `crates/basalt-kanban/tests/fixtures/basic.md` (parsed shape). */
function makeBoard(): KanbanBoard {
  return {
    frontmatter: "---\nkanban-plugin: board\n---\n",
    prelude: [],
    lanes: [
      {
        heading: "## To Do (5)\n",
        title: "To Do",
        wip_limit: 5,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [
          {
            prefix: "- [ ] ",
            check_char: " ",
            title_raw: "Buy milk ^a1b2c3d",
            block_id: "a1b2c3d",
            metadata: { date: null, time: null, tags: [] },
            lines: [],
          },
          {
            prefix: "- [ ] ",
            check_char: " ",
            title_raw: "Fix leaky faucet ^e4f5g6h",
            block_id: "e4f5g6h",
            metadata: { date: null, time: null, tags: [] },
            lines: [],
          },
        ],
      },
      {
        heading: "## In Progress (2)\n",
        title: "In Progress",
        wip_limit: 2,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [
          {
            prefix: "- [x] ",
            check_char: "x",
            title_raw: "Draft feature spec ^i7j8k9l",
            block_id: "i7j8k9l",
            metadata: { date: "2024-01-15", time: "14:30", tags: ["work"] },
            lines: [],
          },
        ],
      },
      {
        heading: "## Done\n",
        title: "Done",
        wip_limit: null,
        should_mark_complete: true,
        collapsed: false,
        prelude: [],
        entries: [
          {
            prefix: "- [x] ",
            check_char: "x",
            title_raw: "Ship v0.1 ^m0n1o2p",
            block_id: "m0n1o2p",
            metadata: { date: "2024-01-10", time: null, tags: ["release"] },
            lines: [],
          },
        ],
      },
    ],
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: true,
  };
}

/** Display title: verbatim title_raw minus its trailing ` ^blockid`. */
function display(card: Card): string {
  return card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");
}

describe("createCard", () => {
  it("generates a 7-char block id and an unchecked card", () => {
    const card = createCard("Test");
    expect(card.prefix).toBe("- [ ] ");
    expect(card.check_char).toBe(" ");
    expect(card.block_id).toHaveLength(7);
    expect(card.title_raw).toMatch(/^Test \^[a-z0-9]{7}$/);
    expect(card.metadata).toEqual({ date: null, time: null, tags: [] });
    expect(card.lines).toEqual([]);
  });
});

describe("toggleCard", () => {
  it("toggles an unchecked card to checked", () => {
    const board = toggleCard(makeBoard(), 0, 0);
    const card = cardAt(board.lanes[0].entries, 0);
    expect(card?.check_char).toBe("x");
    expect(card?.prefix).toBe("- [x] ");
  });

  it("toggles a checked card to unchecked", () => {
    const board = toggleCard(makeBoard(), 1, 0);
    const card = cardAt(board.lanes[1].entries, 0);
    expect(card?.check_char).toBe(" ");
    expect(card?.prefix).toBe("- [ ] ");
  });

  it("returns the board untouched for a raw-line entry", () => {
    const withRaw = makeBoard();
    withRaw.lanes[0].entries = [createCard("A"), "", createCard("B")];
    const board = toggleCard(withRaw, 0, 1);
    expect(board).toBe(withRaw);
  });
});

describe("updateCardTitle", () => {
  it("replaces the display title, preserves the block id", () => {
    const board = updateCardTitle(makeBoard(), 0, 0, "Buy eggs");
    const card = cardAt(board.lanes[0].entries, 0);
    expect(card?.title_raw).toBe("Buy eggs ^a1b2c3d");
  });

  it("handles cards without a block id", () => {
    const board = makeBoard();
    const original = cardAt(board.lanes[0].entries, 0)!;
    board.lanes[0].entries[0] = {
      ...original,
      title_raw: "No block id",
      block_id: null,
    } as Card;
    const updated = updateCardTitle(board, 0, 0, "New title");
    const card = cardAt(updated.lanes[0].entries, 0);
    expect(card?.title_raw).toBe("New title");
  });
});

describe("addCard", () => {
  it("appends a card to the end of a lane", () => {
    const board = addCard(makeBoard(), 0, createCard("New task"));
    const lane = board.lanes[0];
    expect(lane.entries).toHaveLength(3);
    expect(display(cardAt(lane.entries, 2)!)).toBe("New task");
  });

  it("prepends when position is 'prepend'", () => {
    const board = addCard(makeBoard(), 0, createCard("First"), "prepend");
    const lane = board.lanes[0];
    expect(lane.entries).toHaveLength(3);
    expect(display(cardAt(lane.entries, 0)!)).toBe("First");
  });
});

describe("removeCard", () => {
  it("removes the card at the entry index", () => {
    const board = removeCard(makeBoard(), 0, 0);
    expect(board.lanes[0].entries).toHaveLength(1);
    expect(display(cardAt(board.lanes[0].entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
  });

  it("keeps raw lines in place", () => {
    const withRaw = makeBoard();
    const cardB = createCard("B");
    withRaw.lanes[0].entries = [createCard("A"), "", cardB];
    const board = removeCard(withRaw, 0, 0);
    expect(board.lanes[0].entries).toEqual(["", cardB]);
  });
});

describe("moveCard", () => {
  it("moves a card within the same lane", () => {
    const board = moveCard(makeBoard(), 0, 0, 0, 2);
    const lane = board.lanes[0];
    expect(display(cardAt(lane.entries, 0)!)).toBe("Fix leaky faucet");
    expect(display(cardAt(lane.entries, 1)!)).toBe("Buy milk");
  });

  it("moves a card to another lane", () => {
    const board = moveCard(makeBoard(), 0, 0, 1, 1);
    expect(cardCount(board.lanes[0].entries)).toBe(1);
    expect(cardCount(board.lanes[1].entries)).toBe(2);
    expect(display(cardAt(board.lanes[1].entries, 1)!)).toBe("Buy milk");
  });

  it("handles same-lane move where target is after source", () => {
    const board = moveCard(makeBoard(), 0, 1, 0, 0);
    const lane = board.lanes[0];
    expect(display(cardAt(lane.entries, 0)!)).toBe("Fix leaky faucet");
    expect(display(cardAt(lane.entries, 1)!)).toBe("Buy milk");
  });
});

describe("moveLane", () => {
  it("reorders the lane array", () => {
    const board = moveLane(makeBoard(), 0, 2);
    expect(board.lanes.map((lane) => lane.title)).toEqual([
      "In Progress",
      "Done",
      "To Do",
    ]);
  });

  it("no-ops when from === to", () => {
    const board = moveLane(makeBoard(), 1, 1);
    expect(board.lanes.map((lane) => lane.title)).toEqual([
      "To Do",
      "In Progress",
      "Done",
    ]);
  });
});

describe("renameLane", () => {
  it("renames the title and rebuilds the heading, keeping the WIP suffix", () => {
    const board = renameLane(makeBoard(), 0, "Backlog");
    expect(board.lanes[0].title).toBe("Backlog");
    expect(board.lanes[0].heading).toBe("## Backlog (5)\n");
    expect(board.lanes[0].wip_limit).toBe(5);
  });

  it("leaves lanes without a WIP limit suffix-free", () => {
    const board = renameLane(makeBoard(), 2, "Shipped");
    expect(board.lanes[2].heading).toBe("## Shipped\n");
  });

  it("returns the board untouched for empty, blank, or unchanged titles", () => {
    const prev = makeBoard();
    expect(renameLane(prev, 0, "")).toBe(prev);
    expect(renameLane(prev, 0, "   ")).toBe(prev);
    expect(renameLane(prev, 0, "To Do")).toBe(prev);
  });

  it("strips newlines and trims surrounding whitespace", () => {
    const board = renameLane(makeBoard(), 1, "  In\nReview\r\n");
    expect(board.lanes[1].title).toBe("In Review");
    expect(board.lanes[1].heading).toBe("## In Review (2)\n");
  });

  it("keeps the lane entries in place", () => {
    const prev = makeBoard();
    const board = renameLane(prev, 0, "Backlog");
    expect(board.lanes[0].entries).toEqual(prev.lanes[0].entries);
  });
});

describe("addLane", () => {
  it("appends an empty lane with a verbatim heading", () => {
    const board = addLane(makeBoard(), "Ideas");
    expect(board.lanes).toHaveLength(4);
    const lane = board.lanes[3];
    expect(lane.title).toBe("Ideas");
    expect(lane.heading).toBe("## Ideas\n");
    expect(lane.entries).toEqual([]);
    expect(lane.wip_limit).toBeNull();
  });

  it("falls back to New lane for blank titles", () => {
    const board = addLane(makeBoard(), "   ");
    expect(board.lanes[3].title).toBe("New lane");
    expect(board.lanes[3].heading).toBe("## New lane\n");
  });
});

describe("archiveCard", () => {
  it("moves a card into a fresh Archive section", () => {
    const board = archiveCard(makeBoard(), 0, 1);
    expect(board.archive).not.toBeNull();
    expect(board.archive!.heading).toBe("## Archive\n");
    expect(cardCount(board.archive!.entries)).toBe(1);
    expect(display(cardAt(board.archive!.entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
    expect(cardCount(board.lanes[0].entries)).toBe(1);
  });

  it("appends to an existing archive", () => {
    let board = archiveCard(makeBoard(), 0, 1);
    board = archiveCard(board, 0, 0);
    expect(cardCount(board.archive!.entries)).toBe(2);
    expect(display(cardAt(board.archive!.entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
    expect(display(cardAt(board.archive!.entries, 1)!)).toBe("Buy milk");
    expect(cardCount(board.lanes[0].entries)).toBe(0);
  });

  it("leaves the board untouched for a raw-line entry", () => {
    const withRaw = makeBoard();
    withRaw.lanes[0].entries = [createCard("A"), "", createCard("B")];
    const board = archiveCard(withRaw, 0, 1);
    expect(board.archive).toBeNull();
    expect(board.lanes[0].entries).toEqual(withRaw.lanes[0].entries);
  });
});

describe("restoreArchivedCard", () => {
  it("puts the card at the end of the first lane by default", () => {
    let board = archiveCard(makeBoard(), 0, 1);
    board = restoreArchivedCard(board, 0);
    expect(cardCount(board.archive!.entries)).toBe(0);
    expect(display(cardAt(board.lanes[0].entries, 1)!)).toBe(
      "Fix leaky faucet",
    );
  });

  it("restores into the requested lane", () => {
    let board = archiveCard(makeBoard(), 0, 1);
    board = restoreArchivedCard(board, 0, 2);
    expect(display(cardAt(board.lanes[2].entries, 1)!)).toBe(
      "Fix leaky faucet",
    );
  });

  it("keeps other archived cards in order", () => {
    let board = archiveCard(makeBoard(), 0, 1);
    board = archiveCard(board, 0, 0);
    board = restoreArchivedCard(board, 0);
    expect(display(cardAt(board.archive!.entries, 0)!)).toBe("Buy milk");
    expect(cardCount(board.lanes[0].entries)).toBe(1);
  });
});

describe("deleteArchivedCard", () => {
  it("removes the archived card permanently", () => {
    let board = archiveCard(makeBoard(), 0, 1);
    board = archiveCard(board, 0, 0);
    board = deleteArchivedCard(board, 0);
    expect(cardCount(board.archive!.entries)).toBe(1);
    // deleteArchivedCard(0) removed the first archived card ("Fix leaky faucet").
    expect(display(cardAt(board.archive!.entries, 0)!)).toBe("Buy milk");
  });
});

describe("isDefaultLane", () => {
  it("returns true for the three default lanes (case-insensitive)", () => {
    expect(isDefaultLane("To Do")).toBe(true);
    expect(isDefaultLane("In Progress")).toBe(true);
    expect(isDefaultLane("Done")).toBe(true);
    expect(isDefaultLane("to do")).toBe(true);
    expect(isDefaultLane("in progress")).toBe(true);
    expect(isDefaultLane("done")).toBe(true);
    expect(isDefaultLane("To Do")).toBe(true);
    expect(isDefaultLane("In Progress")).toBe(true);
    expect(isDefaultLane("Done")).toBe(true);
  });

  it("returns false for custom lanes", () => {
    expect(isDefaultLane("Backlog")).toBe(false);
    expect(isDefaultLane("Ideas")).toBe(false);
    expect(isDefaultLane("Review")).toBe(false);
    expect(isDefaultLane("New lane")).toBe(false);
    expect(isDefaultLane("To Do something")).toBe(false);
  });
});

describe("removeLane", () => {
  it("removes a custom lane and archives its cards", () => {
    const board = addLane(makeBoard(), "Backlog");
    const withCard = addCard(board, 3, createCard("New task"));
    const removed = removeLane(withCard, 3);
    expect(removed.lanes).toHaveLength(3);
    expect(removed.lanes.map((l) => l.title)).toEqual([
      "To Do",
      "In Progress",
      "Done",
    ]);
    expect(removed.archive).not.toBeNull();
    expect(cardCount(removed.archive!.entries)).toBe(1);
    expect(display(cardAt(removed.archive!.entries, 0)!)).toBe("New task");
  });

  it("removes an empty custom lane without creating an archive", () => {
    const board = addLane(makeBoard(), "Empty Lane");
    const removed = removeLane(board, 3);
    expect(removed.lanes).toHaveLength(3);
    expect(removed.archive).toBeNull();
  });

  it("does not remove default lanes (To Do, In Progress, Done)", () => {
    const board = makeBoard();
    expect(removeLane(board, 0)).toBe(board); // To Do
    expect(removeLane(board, 1)).toBe(board); // In Progress
    expect(removeLane(board, 2)).toBe(board); // Done
    expect(board.lanes).toHaveLength(3);
  });

  it("does not remove default lanes even when they have WIP suffix", () => {
    const board = makeBoard();
    expect(removeLane(board, 0)).toBe(board); // "To Do (5)"
    expect(board.lanes[0].title).toBe("To Do");
  });

  it("returns the board unchanged for an out-of-bounds index", () => {
    const board = makeBoard();
    expect(removeLane(board, 10)).toBe(board);
    expect(removeLane(board, -1)).toBe(board);
  });

  it("keeps other lanes in order", () => {
    const board = addLane(addLane(makeBoard(), "A"), "B");
    const withCards = addCard(
      addCard(board, 3, createCard("A1")),
      4,
      createCard("B1"),
    );
    const removed = removeLane(withCards, 3); // remove "A"
    expect(removed.lanes.map((l) => l.title)).toEqual([
      "To Do",
      "In Progress",
      "Done",
      "B",
    ]);
    expect(cardCount(removed.archive!.entries)).toBe(1);
  });

  it("archives multiple cards from the removed lane", () => {
    const board = addLane(makeBoard(), "Custom");
    const withCards = addCard(
      addCard(board, 3, createCard("Card 1")),
      3,
      createCard("Card 2"),
    );
    const removed = removeLane(withCards, 3);
    expect(cardCount(removed.archive!.entries)).toBe(2);
    expect(display(cardAt(removed.archive!.entries, 0)!)).toBe("Card 1");
    expect(display(cardAt(removed.archive!.entries, 1)!)).toBe("Card 2");
  });

  it("drops raw lines from the removed lane", () => {
    const board = addLane(makeBoard(), "With Raw");
    const withRaw: KanbanBoard = {
      ...board,
      lanes: board.lanes.map((lane, i) =>
        i === 3
          ? {
              ...lane,
              entries: [createCard("Card"), "raw line", createCard("Another")],
            }
          : lane,
      ),
    };
    const removed = removeLane(withRaw, 3);
    expect(cardCount(removed.archive!.entries)).toBe(2);
    // Raw lines are dropped, only cards archived
  });
});

describe("insertionEntryIndex", () => {
  it("points at the entry of the k-th card, preserving raw lines", () => {
    const entries: LaneEntry[] = [
      createCard("A"),
      "",
      createCard("B"),
      "",
      createCard("C"),
    ];
    expect(insertionEntryIndex(entries, 0)).toBe(0);
    expect(insertionEntryIndex(entries, 1)).toBe(2); // after the raw line at 1
    expect(insertionEntryIndex(entries, 3)).toBe(5); // past the last card → append
  });

  it("appends at the very end when cardOrder reaches the card count", () => {
    expect(insertionEntryIndex([createCard("A")], 1)).toBe(1);
    expect(insertionEntryIndex([createCard("A"), "", createCard("B")], 2)).toBe(
      3,
    );
  });

  it("returns entries.length for an empty (or raw-only) lane", () => {
    expect(insertionEntryIndex([], 0)).toBe(0);
    expect(insertionEntryIndex(["", ""], 0)).toBe(2);
  });

  it("skips the origin card for same-lane moves", () => {
    // [A, B, C] — moving B to card-order 0 lands before A (entry 0).
    const entries: LaneEntry[] = [
      createCard("A"),
      createCard("B"),
      createCard("C"),
    ];
    expect(insertionEntryIndex(entries, 0, 1)).toBe(0);
    // Moving A (entry 0) to card-order 2 (after C) lands at the end (entry 3).
    expect(insertionEntryIndex(entries, 2, 0)).toBe(3);
    // Same-lane skip respects raw lines: [A, "", B], move A (entry 0) to
    // card-order 0 → A lands before B but after the raw line (entry 2);
    // card-order 1 → after B (append at 3). Card order counts CARDS only.
    const withRaw: LaneEntry[] = [createCard("A"), "", createCard("B")];
    expect(insertionEntryIndex(withRaw, 0, 0)).toBe(2);
    expect(insertionEntryIndex(withRaw, 1, 0)).toBe(3);
  });
});
