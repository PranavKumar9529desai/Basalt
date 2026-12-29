/**
 * Agent snapshot and DnD seam for native kanban rename editors: agent
 * setValue + press of the sr-only submit commits Card, ColumnHeader and
 * AddCardInput exactly once with trimmed values; Escape cancels; blur and
 * form submit commit. The drag activator guard, midpoint insertion, unmount
 * cleanup and cross-lane lane rendering sit at the end.
 */
import { fireEvent, screen } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { expectChromeLess } from "../../../test/test-utils";
import { createKanbanDnd } from "../hooks/kanbanDnd";
import type { Card as CardModel, KanbanBoard, Lane } from "../types";
import { mountNativeAddCardInput } from "./native/addCardInput";
import { mountNativeArchive } from "./native/archive";
import { mountNativeCard } from "./native/card";
import { mountNativeColumnHeader } from "./native/columnHeader";
import { mountNativeLane } from "./native/lane";

const agent = createAgent();
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
  document.body.replaceChildren();
});

const cardModel: CardModel = {
  prefix: "- [ ] ",
  check_char: " ",
  title_raw: "Old card",
  block_id: null,
  metadata: { date: null, time: null, tags: [] },
  lines: [],
};

const laneModel: Lane = {
  heading: "## To Do",
  title: "To Do",
  wip_limit: null,
  should_mark_complete: false,
  collapsed: false,
  prelude: [],
  entries: [],
};

function mountInBody<T extends { element: HTMLElement; destroy(): void }>(
  handle: T,
): T {
  document.body.appendChild(handle.element);
  cleanups.push(() => handle.destroy());
  return handle;
}

async function agentRename(
  inputLabel: string,
  submitLabel: string,
  value: string,
) {
  const input = agent
    .snapshot()
    .find((item) => item.label === inputLabel && !item.offPage);
  expect(input).toBeTruthy();
  expect(input!.actions).toContain("setValue");
  const submit = agent
    .snapshot()
    .find((item) => item.label === submitLabel && !item.offPage);
  expect(submit).toBeTruthy();
  expect(submit!.actions).toContain("press");

  const set = await agent.act({
    steps: [{ ref: input!.ref, action: "setValue", args: [value] }],
  });
  expect(set.ok).toBe(true);
  const pressed = await agent.act({
    steps: [{ ref: submit!.ref, action: "press" }],
  });
  expect(pressed.ok).toBe(true);
}

describe("kanban rename agent snapshot", () => {
  it("commits a card rename via agent setValue + press", async () => {
    const onRename = vi.fn();
    mountInBody(
      mountNativeCard({
        id: "card-1",
        card: cardModel,
        onToggle: vi.fn(),
        onRename,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Old card" }));
    expectChromeLess(screen.getByLabelText('Rename card "Old card"'));

    await agentRename(
      'Rename card "Old card"',
      'Confirm rename of card "Old card"',
      "  New card  ",
    );

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith("New card");
    expect(screen.queryByLabelText('Rename card "Old card"')).toBe(null);
  });

  it("commits a lane rename via agent setValue + press", async () => {
    const onRenameLane = vi.fn();
    mountInBody(
      mountNativeColumnHeader({
        lane: laneModel,
        laneIndex: 0,
        onRenameLane,
        onRemoveLane: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "To Do" }));
    expectChromeLess(screen.getByLabelText('Rename lane "To Do"'));

    await agentRename(
      'Rename lane "To Do"',
      'Confirm rename of lane "To Do"',
      "  Doing  ",
    );

    expect(onRenameLane).toHaveBeenCalledTimes(1);
    expect(onRenameLane).toHaveBeenCalledWith(0, "Doing");
    expect(screen.queryByLabelText('Rename lane "To Do"')).toBe(null);
  });

  it("adds a card via agent setValue + press", async () => {
    const onAdd = vi.fn();
    mountInBody(mountNativeAddCardInput({ onAdd, laneTitle: "To Do" }));
    fireEvent.click(screen.getByRole("button", { name: /Add a card/ }));

    const input = screen.getByLabelText('New card title in "To Do"');
    expect(input.className).toContain("focus-visible:ring-0");
    expect(input.className).not.toContain("focus-visible:ring-1");
    expect(input.className).not.toContain("focus-visible:ring-inset");
    expect(input.className).not.toContain("ring-[var(--sat-accent-primary)]");

    await agentRename(
      'New card title in "To Do"',
      'Add card to lane "To Do"',
      "  Fresh card  ",
    );

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith("Fresh card");
    expect(screen.getByRole("button", { name: /Add a card/ })).toBeTruthy();
  });

  it("Escape cancels a card rename and following blur does not commit", () => {
    const onRename = vi.fn();
    mountInBody(
      mountNativeCard({
        id: "card-1",
        card: cardModel,
        onToggle: vi.fn(),
        onRename,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Old card" }));
    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename card "Old card"',
    );
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Rename card "Old card"')).toBe(null);
  });

  it("gates Delete lane with the archive count and runs it for non-default lanes", () => {
    const onRemoveLane = vi.fn();
    const lane: Lane = {
      ...laneModel,
      title: "Review",
      heading: "## Review\n",
      entries: [cardModel],
    };
    mountInBody(
      mountNativeColumnHeader({
        lane,
        laneIndex: 1,
        onRenameLane: vi.fn(),
        onRemoveLane,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: 'Lane actions for "Review"' }),
    );
    const del = screen.getByRole("menuitem", {
      name: "Delete lane",
      hidden: true,
    });
    expect(del.getAttribute("data-agent-confirm")).toBe(
      'Deletes the "Review" lane; its 1 card(s) move to the archive',
    );
    expect(del.getAttribute("data-variant")).toBe("destructive");
    fireEvent.click(del);
    expect(onRemoveLane).toHaveBeenCalledTimes(1);
  });

  it("expands the archive and restores or deletes cards with confirm gating", () => {
    const onRestore = vi.fn();
    const onDelete = vi.fn();
    const handle = mountInBody(
      mountNativeArchive({ onRestore, onDelete }),
    );
    handle.update({
      marker: "***\n",
      prelude: [],
      heading: "## Archive\n",
      entries: [cardModel],
    });
    fireEvent.click(screen.getByRole("button", { name: /Archive/ }));

    const restore = screen.getByRole("button", {
      name: 'Restore card "Old card"',
    });
    const del = screen.getByRole("button", {
      name: 'Delete card "Old card" permanently',
    });
    expect(del.getAttribute("data-agent-confirm")).toBe(
      'Deletes the archived card "Old card" permanently',
    );
    fireEvent.click(restore);
    expect(onRestore).toHaveBeenCalledWith(0);
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledWith(0);
  });

  it("form submit commits a lane rename (human Enter path)", () => {
    const onRenameLane = vi.fn();
    mountInBody(
      mountNativeColumnHeader({
        lane: laneModel,
        laneIndex: 2,
        onRenameLane,
        onRemoveLane: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "To Do" }));
    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename lane "To Do"',
    );
    fireEvent.change(input, { target: { value: "Review" } });
    const form = input.closest("form");
    expect(form).toBeTruthy();
    fireEvent.submit(form!);

    expect(onRenameLane).toHaveBeenCalledTimes(1);
    expect(onRenameLane).toHaveBeenCalledWith(2, "Review");
  });

  it("blur commits a card rename for humans", () => {
    const onRename = vi.fn();
    mountInBody(
      mountNativeCard({
        id: "card-1",
        card: cardModel,
        onToggle: vi.fn(),
        onRename,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Old card" }));
    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename card "Old card"',
    );
    fireEvent.change(input, { target: { value: "Blurred card" } });
    fireEvent.blur(input);

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith("Blurred card");
  });

  function makeDragBoard(): KanbanBoard {
    const dragCard = (title: string): CardModel => ({
      prefix: "- [ ] ",
      check_char: " ",
      title_raw: title,
      block_id: null,
      metadata: { date: null, time: null, tags: [] },
      lines: [],
    });
    const lane = (
      title: string,
      entries: KanbanBoard["lanes"][number]["entries"],
    ): KanbanBoard["lanes"][number] => ({
      heading: `## ${title}\n`,
      title,
      wip_limit: null,
      should_mark_complete: false,
      collapsed: false,
      prelude: [],
      entries,
    });
    return {
      frontmatter: null,
      prelude: [],
      lanes: [
        lane("To Do", [dragCard("Buy milk"), dragCard("Plan week")]),
        lane("Done", [dragCard("Ship v0.1")]),
      ],
      archive: null,
      settings: null,
      trailing_raw: [],
      trailing_newline: true,
    };
  }

  it("renders a cross-lane dragged card in the target lane with origin indices", () => {
    const board = makeDragBoard();
    const onToggle = vi.fn();
    mountInBody(
      mountNativeLane({
        id: "lane-1",
        lane: board.lanes[1]!,
        board,
        cardIds: ["card-0-0", "card-1-0"],
        overLaneId: null,
        onToggle,
        onRename: vi.fn(),
        onRenameLane: vi.fn(),
        onRemoveLane: vi.fn(),
        onAddCard: vi.fn(),
        onOpenCardMenu: vi.fn(),
        hideDates: false,
        hideTags: false,
        laneWidth: 280,
      }),
    );

    expect(screen.getByRole("button", { name: "Buy milk" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: 'Mark complete "Buy milk"' }),
    );
    // Origin indices (lane 0), not the lane the card is visiting.
    expect(onToggle).toHaveBeenCalledWith(0, 0);
  });

  it("guards rename controls, computes midpoint insertion on frozen rects, and cleans up on unmount", async () => {
    const board = makeDragBoard();
    const applyMutation = vi.fn();
    const dnd = createKanbanDnd({ board, applyMutation });

    const boardEl = document.createElement("div");
    boardEl.setAttribute("data-kanban-board", "");
    boardEl.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        width: 400,
        height: 400,
        top: 0,
        right: 400,
        bottom: 400,
        left: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const lane1 = document.createElement("section");
    lane1.setAttribute("data-kanban-lane-id", "lane-1");
    lane1.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 80,
        width: 120,
        height: 120,
        top: 80,
        right: 120,
        bottom: 200,
        left: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const body1 = document.createElement("div");
    body1.setAttribute("data-kanban-lane-body", "");
    body1.getBoundingClientRect = lane1.getBoundingClientRect;

    const overCard = document.createElement("div");
    overCard.setAttribute("data-kanban-card-id", "card-1-0");
    overCard.textContent = "Ship v0.1";
    overCard.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 100,
        width: 100,
        height: 40,
        top: 100,
        right: 100,
        bottom: 140,
        left: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    body1.appendChild(overCard);
    lane1.appendChild(body1);
    boardEl.appendChild(lane1);
    document.body.appendChild(boardEl);
    dnd.setBoardElement(boardEl);

    const activator = document.createElement("div");
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Rename activator");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.setAttribute("data-no-drag", "");
    trigger.textContent = "Rename trigger";
    const surface = document.createElement("span");
    surface.textContent = "Card surface";
    activator.append(input, trigger, surface);
    activator.addEventListener(
      "pointerdown",
      dnd.onItemPointerDown("card-0-0"),
    );
    document.body.appendChild(activator);

    const down = { button: 0, clientX: 0, clientY: 0 };
    fireEvent.pointerDown(trigger, down);
    fireEvent.pointerMove(window, { clientX: 30, clientY: 30 });
    expect(dnd.activeId.get()).toBeNull();

    fireEvent.pointerDown(input, down);
    fireEvent.pointerMove(window, { clientX: 30, clientY: 30 });
    expect(dnd.activeId.get()).toBeNull();

    fireEvent.pointerDown(surface, down);
    // Past the over card's midpoint (120), short of its bottom edge (140).
    fireEvent.pointerMove(window, { clientX: 10, clientY: 130 });
    expect(dnd.activeId.get()).toBe("card-0-0");
    const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]");
    expect(ghost?.parentElement).toBe(document.body);
    expect(ghost?.style.transform).toBe("translate3d(10px, 130px, 0)");
    expect(dnd.dropTarget.get()?.insertIndex).toBe(1);
    expect(document.querySelector("[data-drag-shield]")).not.toBeNull();
    // Items hold their positions mid-drag (header counts stay truthful).
    expect(dnd.items.get().cards["lane-1"]).toEqual(["card-1-0"]);

    // Back above the midpoint past hysteresis: the card lands before the over card.
    fireEvent.pointerMove(window, { clientX: 10, clientY: 110 });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(dnd.dropTarget.get()?.insertIndex).toBe(0);

    dnd.destroy();
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(document.querySelector("[data-drag-shield]")).toBeNull();
    expect(document.querySelector("[data-drag-indicator]")).toBeNull();
  });
});
