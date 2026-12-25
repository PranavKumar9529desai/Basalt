import { describe, expect, it, vi } from "vitest";
import type { Card, KanbanBoard } from "./types";
import {
  activateKanbanRuntime,
  kanbanRuntimeDescriptor,
} from "./runtime";

function card(title: string, blockId: string): Card {
  return {
    prefix: "- [ ] ",
    check_char: " ",
    title_raw: `${title} ^${blockId}`,
    block_id: blockId,
    metadata: { date: null, time: null, tags: [] },
    lines: [],
  };
}

function boardFixture(): KanbanBoard {
  return {
    frontmatter: null,
    prelude: [],
    lanes: [
      {
        heading: "## To Do\n",
        title: "To Do",
        wip_limit: null,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [card("Alpha", "aaaaaaa"), card("Beta", "bbbbbbb")],
      },
      {
        heading: "## Doing\n",
        title: "Doing",
        wip_limit: null,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [card("Gamma", "ccccccc")],
      },
    ],
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: true,
  };
}

describe("kanban runtime activation", () => {
  it("exposes descriptor metadata and runs board mutations", () => {
    expect(kanbanRuntimeDescriptor).toMatchObject({ id: "kanban", name: "kanban" });
    expect(kanbanRuntimeDescriptor.activate).toBe(activateKanbanRuntime);
    const runtime = activateKanbanRuntime({ board: boardFixture() });
    expect(runtime.id).toBe("kanban");
    expect(runtime.getSnapshot()).toEqual({
      hasBoard: true,
      laneCount: 2,
      cardCount: 3,
    });

    const created = runtime.controller.createCard("Delta");
    expect(created.block_id).toMatch(/^[a-z0-9]{7}$/);
    runtime.addCard(0, created);
    expect(runtime.getSnapshot().cardCount).toBe(4);

    runtime.toggleCard(0, 0);
    expect((runtime.getBoard()!.lanes[0]!.entries[0] as Card).check_char).toBe("x");
    runtime.controller.updateCardTitle(0, 0, "Alpha edited");
    expect(runtime.controller.cardAt(runtime.getBoard()!.lanes[0]!.entries, 0)).toMatchObject({
      title_raw: "Alpha edited ^aaaaaaa",
    });
    runtime.controller.moveCard(0, 0, 1, 1);
    expect(runtime.getSnapshot().cardCount).toBe(4);

    runtime.controller.renameLane(1, "Review");
    expect(runtime.getBoard()!.lanes[1]!.heading).toBe("## Review\n");
    runtime.controller.addLane("Backlog");
    expect(runtime.getSnapshot().laneCount).toBe(3);
    runtime.controller.moveLane(2, 0);
    expect(runtime.getBoard()!.lanes[0]!.title).toBe("Backlog");
    runtime.controller.removeLane(0);
    expect(runtime.getSnapshot().laneCount).toBe(2);
    runtime.controller.removeCard(0, 0);
    expect(runtime.getSnapshot().cardCount).toBe(3);
    runtime.dispose();
  });

  it("archives, restores, and deletes cards", () => {
    const runtime = activateKanbanRuntime({ board: boardFixture() });
    runtime.archiveCard(0, 0);
    expect(runtime.getSnapshot().cardCount).toBe(2);
    expect(runtime.getBoard()!.archive!.entries).toHaveLength(1);
    runtime.controller.restoreArchivedCard(0, 0);
    expect(runtime.getSnapshot().cardCount).toBe(3);
    expect(runtime.getBoard()!.archive!.entries).toHaveLength(0);
    runtime.archiveCard(0, 0);
    runtime.controller.deleteArchivedCard(0);
    expect(runtime.getBoard()!.archive!.entries).toHaveLength(0);
    runtime.dispose();
  });

  it("builds drag items/snapshots and commits a cross-lane card move", () => {
    const runtime = activateKanbanRuntime({ board: boardFixture() });
    expect(runtime.controller.displayTitle(card("Title", "aaaaaaa"))).toBe("Title");
    expect(runtime.controller.laneIndexFromId("lane-2")).toBe(2);
    expect(runtime.controller.isLaneId("lane-0")).toBe(true);
    expect(runtime.controller.selectContinuationLines(["one", "two", "three"], "t", 2)).toEqual({
      visible: ["two", "three"],
      hiddenCount: 1,
    });

    const items = runtime.buildItems();
    expect(items.lanes).toEqual(["lane-0", "lane-1"]);
    const snapshot = runtime.controller.buildSnapshot()!;
    expect(runtime.controller.resolveLaneCards(["card-aaaaaaa"])).toHaveLength(1);
    expect(runtime.controller.findLaneOf(items, "card-aaaaaaa")).toBe("lane-0");
    expect(
      runtime.controller.insertCardInto(["card-a", "card-b"], "card-a", "card-b", true),
    ).toEqual(["card-b", "card-a"]);

    items.cards["lane-1"] = ["card-aaaaaaa", "card-ccccccc"];
    items.cards["lane-0"] = ["card-bbbbbbb"];
    runtime.controller.commitDrop(snapshot, items, "card-aaaaaaa", "lane-1");
    const moved = runtime.getBoard()!.lanes[1]!.entries;
    expect(moved.filter((entry): entry is Card => typeof entry !== "string")).toHaveLength(2);
    runtime.dispose();
  });

  it("parses preview content through the injected port and fences dispose", async () => {
    let resolvePreview: ((board: KanbanBoard) => void) | undefined;
    const parsePreview = vi.fn(
      (_content: string) =>
        new Promise<KanbanBoard>((resolve) => {
          resolvePreview = resolve;
        }),
    );
    const runtime = activateKanbanRuntime({
      parsePreviewPort: { parsePreview },
    });
    const pending = runtime.parsePreview("board text");
    expect(parsePreview).toHaveBeenCalledWith("board text");
    resolvePreview?.(boardFixture());
    await expect(pending).resolves.toMatchObject({ lanes: expect.any(Array) });
    expect(runtime.getSnapshot().laneCount).toBe(2);

    runtime.reset();
    expect(runtime.getSnapshot()).toEqual({
      hasBoard: false,
      laneCount: 0,
      cardCount: 0,
    });
    runtime.setBoard(boardFixture());
    runtime.dispose();
    expect(runtime.addCard(0, card("Ignored", "ddddddd"))).toBeNull();
    await expect(runtime.parsePreview("again")).resolves.toBeUndefined();
    expect(parsePreview).toHaveBeenCalledTimes(1);
  });
});
