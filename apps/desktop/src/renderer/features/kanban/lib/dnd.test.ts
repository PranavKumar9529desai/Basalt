/**
 * DnD layout + drop-commit helpers (ADR-042 §2.5 rework). These are the
 * pure functions `useKanbanDnd` drives: id building, snapshot capture,
 * live container math, and the single-mutation drop commit. What must be
 * pinned here is the mapping from
 * "final visual card order" to entry-index board mutations, including the
 * no-op drop-back guards that used to drop cards into the void.
 */

import { describe, expect, it, vi } from "vitest";
import type { KanbanBoard } from "../types";
import { createCard } from "./board";
import {
  buildItems,
  buildSnapshot,
  commitDrop,
  findLaneOf,
  insertCardInto,
  resolveLaneCards,
} from "./dnd";

function makeBoard(): KanbanBoard {
  return {
    frontmatter: "---\nkanban-plugin: board\n---\n",
    prelude: [],
    lanes: [
      {
        heading: "## To Do\n",
        title: "To Do",
        wip_limit: null,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [createCard("Buy milk"), createCard("Plan week")],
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

describe("buildItems / buildSnapshot", () => {
  it("maps cards to stable block-id lane layouts", () => {
    const board = makeBoard();
    const items = buildItems(board);
    const snapshot = buildSnapshot(board)!;
    expect(items.lanes).toEqual(["lane-0", "lane-1"]);
    expect(items.cards["lane-0"]).toHaveLength(2);
    // Every card id is registered with its origin.
    expect(snapshot.cards.size).toBe(3);
    for (const id of [...items.cards["lane-0"], ...items.cards["lane-1"]]) {
      expect(snapshot.cards.get(id)).toBeDefined();
    }
  });

  it("finds the current lane of any card or lane id", () => {
    const items = buildItems(makeBoard());
    const card = items.cards["lane-0"][0];
    expect(findLaneOf(items, "lane-0")).toBe("lane-0");
    expect(findLaneOf(items, card)).toBe("lane-0");
    expect(findLaneOf(items, "nope")).toBeNull();
  });
});

describe("resolveLaneCards", () => {
  it("resolves a cross-lane dragged card from the board, with origin indices", () => {
    const board = makeBoard();
    const items = buildItems(board);
    const dragged = items.cards["lane-0"][0];
    const target = items.cards["lane-1"][0];
    // Live layout mid-drag: the lane-0 card now sits in lane-1's list.
    const resolved = resolveLaneCards(board, [dragged, target]);

    expect(resolved.map((card) => card.cid)).toEqual([dragged, target]);
    expect(resolved[0].entry).toMatchObject({
      title_raw: expect.stringContaining("Buy milk"),
    });
    expect(resolved[0].laneIndex).toBe(0);
    expect(resolved[0].entryIndex).toBe(0);
    expect(resolved[1].laneIndex).toBe(1);
  });

  it("drops ids the board no longer holds instead of inventing entries", () => {
    const board = makeBoard();
    expect(resolveLaneCards(board, ["card-missing"])).toEqual([]);
  });
});

describe("insertCardInto", () => {
  it("inserts before the over card, after it when below, appends for a lane", () => {
    const cards = ["c1", "c2", "c3"];
    expect(insertCardInto(cards, "x", "c2", false)).toEqual([
      "c1",
      "x",
      "c2",
      "c3",
    ]);
    expect(insertCardInto(cards, "x", "c2", true)).toEqual([
      "c1",
      "c2",
      "x",
      "c3",
    ]);
    expect(insertCardInto(cards, "x", "lane-0", false)).toEqual([
      "c1",
      "c2",
      "c3",
      "x",
    ]);
  });
});

describe("commitDrop", () => {
  it("moves a card across lanes to the over card (mutation layer sees entry indices)", () => {
    const board = makeBoard();
    const snapshot = buildSnapshot(board)!;
    const items = buildItems(board);
    const active = items.cards["lane-0"][0]; // "Buy milk" (entry 0 of lane 0)
    const over = items.cards["lane-1"][0]; // "Ship v0.1"
    const finalLayout = {
      ...items,
      cards: {
        "lane-0": items.cards["lane-0"].filter((id) => id !== active),
        "lane-1": insertCardInto(items.cards["lane-1"], active, over, false),
      },
    };
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    commitDrop(snapshot, finalLayout, active, over, applyMutation);

    expect(applyMutation).toHaveBeenCalledTimes(1);
    const moved = applyMutation.mock.calls[0][0](board);
    // "Buy milk" now leads lane 1; lane 0 keeps "Plan week".
    const lane0Titles = moved.lanes[0].entries.map((e) =>
      e === "Ship v0.1" ? "" : (e as { title_raw: string }).title_raw,
    );
    expect(lane0Titles[0]).toContain("Plan week");
    expect(moved.lanes[1].entries).toHaveLength(2);
    expect(moved.lanes[1].entries[0]).toMatchObject({
      title_raw: expect.stringContaining("Buy milk"),
    });
  });

  it("is a no-op when a card drops back onto its own slot", () => {
    const board = makeBoard();
    const snapshot = buildSnapshot(board)!;
    const items = buildItems(board);
    const applyMutation = vi.fn();
    commitDrop(
      snapshot,
      items,
      items.cards["lane-0"][0],
      items.cards["lane-0"][1],
      applyMutation,
    );
    expect(applyMutation).not.toHaveBeenCalled();
  });

  it("appends to the lane end when the over target is the lane itself (drop below all cards)", () => {
    const board = makeBoard();
    const snapshot = buildSnapshot(board)!;
    const items = buildItems(board);
    const [a] = items.cards["lane-0"];
    // Live reorder moved card a to the very end; the hot spot bottom was
    // the lane body, so `overId` is the lane id.
    const finalLayout = {
      ...items,
      cards: {
        ...items.cards,
        "lane-0": [items.cards["lane-0"][1], items.cards["lane-0"][0]],
      },
    };
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    commitDrop(snapshot, finalLayout, a, "lane-0", applyMutation);
    expect(applyMutation).toHaveBeenCalledTimes(1);
    const reordered = applyMutation.mock.calls[0][0](board);
    expect(reordered.lanes[0].entries).toHaveLength(2);
    expect(reordered.lanes[0].entries[1]).toMatchObject({
      title_raw: expect.stringContaining("Buy milk"),
    });
  });

  it("commits a same-lane reorder when the card order actually changed", () => {
    const board = makeBoard();
    const snapshot = buildSnapshot(board)!;
    const items = buildItems(board);
    const [a, b] = items.cards["lane-0"];
    const finalLayout = {
      ...items,
      cards: { ...items.cards, "lane-0": [b, a] },
    };
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    commitDrop(snapshot, finalLayout, a, b, applyMutation);
    expect(applyMutation).toHaveBeenCalledTimes(1);
    const reordered = applyMutation.mock.calls[0][0](board);
    expect(reordered.lanes[0].entries[0]).toMatchObject({
      title_raw: expect.stringContaining("Plan week"),
    });
  });

  it("commits a lane reorder", () => {
    const board = makeBoard();
    const snapshot = buildSnapshot(board)!;
    const items = buildItems(board);
    const finalLayout = { ...items, lanes: ["lane-1", "lane-0"] };
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    commitDrop(snapshot, finalLayout, "lane-0", "lane-1", applyMutation);
    expect(applyMutation).toHaveBeenCalledTimes(1);
    const reordered = applyMutation.mock.calls[0][0](board);
    expect(reordered.lanes.map((lane) => lane.title)).toEqual([
      "Done",
      "To Do",
    ]);
  });
});
