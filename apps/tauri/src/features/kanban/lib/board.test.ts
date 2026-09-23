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
  moveCard,
  moveLane,
  removeCard,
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
          createCard("Buy milk"),
          createCard("Fix leaky faucet"),
          createCard("Plan week"),
        ],
      },
      {
        heading: "## In Progress (2)\n",
        title: "In Progress",
        wip_limit: 2,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [createCard("Draft feature spec")],
      },
      {
        heading: "## Done\n",
        title: "Done",
        wip_limit: null,
        should_mark_complete: true,
        collapsed: false,
        prelude: [],
        entries: [createCard("Ship v0.1")],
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
  it("builds a card with a `- [ ] ` prefix and a block id", () => {
    const card = createCard("Buy milk");
    expect(card.prefix).toBe("- [ ] ");
    expect(card.check_char).toBe(" ");
    expect(display(card)).toBe("Buy milk");
    expect(card.block_id).toMatch(/^[a-zA-Z0-9]+$/);
    expect(card.lines).toEqual([]);
  });
});

describe("toggleCard", () => {
  it("flips the check char between ` ` and `x` at the correct offset", () => {
    const toggled = toggleCard(makeBoard(), 0, 0);
    const card = cardAt(toggled.lanes[0].entries, 0)!;
    expect(card.check_char).toBe("x");
    expect(card.prefix).toBe("- [x] ");
    expect(display(card)).toBe("Buy milk");
  });

  it("round-trips back to open", () => {
    const checked = toggleCard(makeBoard(), 0, 0);
    const back = toggleCard(checked, 0, 0);
    expect(cardAt(back.lanes[0].entries, 0)!.check_char).toBe(" ");
  });

  it("leaves other lanes untouched", () => {
    const toggled = toggleCard(makeBoard(), 1, 0);
    expect(toggled.lanes[0].entries).toHaveLength(3);
    expect(toggled.lanes[2].entries).toHaveLength(1);
  });
});

describe("updateCardTitle", () => {
  it("renames without touching the block id when present", () => {
    const withId = makeBoard();
    withId.lanes[0].entries = [
      ...withId.lanes[0].entries,
      {
        ...createCard("Old title"),
        title_raw: "Old title ^abc123",
        block_id: "abc123",
      },
    ];
    const renamed = updateCardTitle(withId, 0, 3, "New title");
    expect(cardAt(renamed.lanes[0].entries, 3)!.title_raw).toBe(
      "New title ^abc123",
    );
  });

  it("renames a plain card without a block id suffix", () => {
    const renamed = updateCardTitle(makeBoard(), 0, 0, "Named");
    expect(display(cardAt(renamed.lanes[0].entries, 0)!)).toBe("Named");
  });
});

describe("addCard", () => {
  it("appends to the lane end by default", () => {
    const board = addCard(makeBoard(), 0, createCard("Plan weekend"));
    const entries = board.lanes[0].entries;
    expect(entries).toHaveLength(4);
    expect(display(cardAt(entries, 3)!)).toBe("Plan weekend");
  });

  it("prepends ahead of every entry when told to", () => {
    const board = addCard(makeBoard(), 0, createCard("Urgent"), "prepend");
    const entries = board.lanes[0].entries;
    expect(entries).toHaveLength(4);
    expect(display(cardAt(entries, 0)!)).toBe("Urgent");
  });

  it("mutates immutably — the source board keeps its original entries", () => {
    const source = makeBoard();
    const board = addCard(source, 0, createCard("Later"));
    expect(source.lanes[0].entries).toHaveLength(3);
    expect(board.lanes[0].entries).toHaveLength(4);
  });
});

describe("removeCard", () => {
  it("deletes the card entry, shifting later entries down", () => {
    const board = removeCard(makeBoard(), 0, 1);
    const entries = board.lanes[0].entries;
    expect(entries).toHaveLength(2);
    expect(display(cardAt(entries, 0)!)).toBe("Buy milk");
    expect(display(cardAt(entries, 1)!)).toBe("Plan week");
  });
});

describe("moveCard", () => {
  it("reorders within a lane (toEntry is a pre-removal index)", () => {
    const board = moveCard(makeBoard(), 0, 0, 0, 2);
    expect(display(cardAt(board.lanes[0].entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
    expect(display(cardAt(board.lanes[0].entries, 1)!)).toBe("Buy milk");
    expect(display(cardAt(board.lanes[0].entries, 2)!)).toBe("Plan week");
  });

  it("moves a card across lanes", () => {
    const board = moveCard(makeBoard(), 0, 0, 1, 0);
    const source = board.lanes[0].entries;
    const target = board.lanes[1].entries;
    expect(source).toHaveLength(2);
    expect(target).toHaveLength(2);
    expect(display(cardAt(source, 0)!)).toBe("Fix leaky faucet");
    expect(display(cardAt(target, 0)!)).toBe("Buy milk");
    expect(display(cardAt(target, 1)!)).toBe("Draft feature spec");
  });

  it("respects raw separator lines during a same-lane reorder", () => {
    const withRaw = makeBoard();
    withRaw.lanes[0].entries = [createCard("A"), "", createCard("B")];
    const moved = moveCard(withRaw, 0, 0, 0, 2);
    // Block ids are random per createCard — compare display titles + the raw line.
    const titles = moved.lanes[0].entries.map((e) =>
      typeof e === "string" ? e : display(e),
    );
    expect(titles).toEqual(["", "A", "B"]);
  });

  it("is a no-op for a raw-line entry", () => {
    const withRaw = makeBoard();
    withRaw.lanes[0].entries = ["", createCard("A")];
    const moved = moveCard(withRaw, 0, 0, 0, 1);
    expect(moved.lanes[0].entries).toEqual(withRaw.lanes[0].entries);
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
    expect(cardCount(board.lanes[0].entries)).toBe(2);
    expect(board.archive).not.toBeNull();
    expect(board.archive!.heading).toBe("## Archive\n");
    expect(display(cardAt(board.archive!.entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
  });

  it("appends to an existing archive", () => {
    const once = archiveCard(makeBoard(), 0, 1);
    const twice = archiveCard(once, 0, 0);
    expect(display(cardAt(twice.archive!.entries, 0)!)).toBe(
      "Fix leaky faucet",
    );
    expect(display(cardAt(twice.archive!.entries, 1)!)).toBe("Buy milk");
    expect(cardCount(twice.lanes[0].entries)).toBe(1);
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
    expect(display(cardAt(board.lanes[0].entries, 2)!)).toBe(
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
    expect(cardCount(board.lanes[0].entries)).toBe(2);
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
