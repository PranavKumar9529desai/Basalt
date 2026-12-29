// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KanbanBoard } from "../types";
import { createCard } from "../lib/board";
import { buildItems } from "../lib/dnd";
import { createKanbanDnd } from "./kanbanDnd";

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
        entries: [createCard("Alpha"), createCard("Beta")],
      },
      {
        heading: "## Empty\n",
        title: "Empty",
        wip_limit: null,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [],
      },
    ],
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: true,
  };
}

function mockRect(
  el: HTMLElement,
  rect: { x: number; y: number; width: number; height: number },
): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: rect.x,
      y: rect.y,
      left: rect.x,
      top: rect.y,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
      width: rect.width,
      height: rect.height,
      toJSON: () => rect,
    }),
  });
}

function pointerEvent(
  type: string,
  init: { clientX: number; clientY: number; button?: number; pointerId?: number },
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
    button: init.button ?? 0,
  });
  Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
  return event as unknown as PointerEvent;
}

function buildDom(board: KanbanBoard) {
  // Simulate a `.workspace-leaf` with `contain: strict` shifted by a sidebar + tab bar.
  const leaf = document.createElement("div");
  leaf.className = "workspace-leaf";
  leaf.style.contain = "strict";
  mockRect(leaf, { x: 280, y: 40, width: 900, height: 600 });

  const boardEl = document.createElement("div");
  boardEl.setAttribute("data-kanban-board", "");
  mockRect(boardEl, { x: 280, y: 40, width: 900, height: 600 });

  const items = buildItems(board);

  const lane0 = document.createElement("section");
  lane0.setAttribute("data-kanban-lane-id", "lane-0");
  mockRect(lane0, { x: 300, y: 50, width: 280, height: 500 });
  const body0 = document.createElement("div");
  body0.setAttribute("data-kanban-lane-body", "");
  mockRect(body0, { x: 300, y: 90, width: 280, height: 460 });

  const card0 = document.createElement("div");
  card0.setAttribute("data-kanban-card-id", items.cards["lane-0"][0]!);
  mockRect(card0, { x: 308, y: 96, width: 264, height: 44 });

  const card1 = document.createElement("div");
  card1.setAttribute("data-kanban-card-id", items.cards["lane-0"][1]!);
  mockRect(card1, { x: 308, y: 148, width: 264, height: 44 });

  body0.append(card0, card1);
  lane0.appendChild(body0);

  const lane1 = document.createElement("section");
  lane1.setAttribute("data-kanban-lane-id", "lane-1");
  mockRect(lane1, { x: 590, y: 50, width: 280, height: 500 });
  const body1 = document.createElement("div");
  body1.setAttribute("data-kanban-lane-body", "");
  mockRect(body1, { x: 590, y: 90, width: 280, height: 460 });
  lane1.appendChild(body1);

  boardEl.append(lane0, lane1);
  leaf.appendChild(boardEl);
  document.body.appendChild(leaf);

  return { leaf, boardEl, lane0, lane1, card0, card1, items };
}

describe("createKanbanDnd", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    document.body.removeAttribute("data-drag-shield-holders");
  });

  it("mounts the ghost on document.body outside contain:strict leaf with exact client coordinates", () => {
    const board = makeBoard();
    const { leaf, boardEl, card0, items } = buildDom(board);
    const applyMutation = vi.fn();
    const dnd = createKanbanDnd({ board, applyMutation });
    dnd.setBoardElement(boardEl);

    const id = items.cards["lane-0"][0]!;
    const down = pointerEvent("pointerdown", { clientX: 330, clientY: 110 });
    Object.defineProperty(down, "currentTarget", { value: card0 });
    dnd.onItemPointerDown(id)(down);

    // Move past 5px threshold.
    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 340, clientY: 120 }),
    );

    const ghost = document.querySelector<HTMLElement>("[data-drag-ghost]");
    expect(ghost).not.toBeNull();
    expect(ghost?.parentElement).toBe(document.body);
    expect(leaf.contains(ghost)).toBe(false);
    // offsetX = 330 - 308 = 22, offsetY = 110 - 96 = 14
    // expected = (340 - 22, 120 - 14) = (318, 106)
    expect(ghost?.style.transform).toBe("translate3d(318px, 106px, 0)");

    dnd.destroy();
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(document.querySelector("[data-drag-shield]")).toBeNull();
  });

  it("shows a horizontal insertion pill in an empty lane and commits the move on drop", () => {
    const board = makeBoard();
    const { boardEl, card0, items } = buildDom(board);
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    const dnd = createKanbanDnd({ board, applyMutation });
    dnd.setBoardElement(boardEl);

    const id = items.cards["lane-0"][0]!;
    const down = pointerEvent("pointerdown", { clientX: 330, clientY: 110 });
    Object.defineProperty(down, "currentTarget", { value: card0 });
    dnd.onItemPointerDown(id)(down);

    // Drag into empty lane 1.
    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 650, clientY: 130 }),
    );

    const indicator = document.querySelector<HTMLElement>(
      "[data-drag-indicator]",
    );
    expect(indicator).not.toBeNull();
    expect(indicator?.parentElement).toBe(document.body);
    expect(indicator?.dataset.orientation).toBe("vertical");
    expect(dnd.overLaneId.get()).toBe("lane-1");
    // Live items stay unchanged mid-drag so header counts remain accurate.
    expect(dnd.items.get().cards["lane-0"]).toHaveLength(2);
    expect(dnd.items.get().cards["lane-1"]).toHaveLength(0);

    window.dispatchEvent(
      pointerEvent("pointerup", { clientX: 650, clientY: 130 }),
    );
    expect(applyMutation).toHaveBeenCalledTimes(1);
    const moved = applyMutation.mock.calls[0]![0](board);
    expect(moved.lanes[0]!.entries).toHaveLength(1);
    expect(moved.lanes[1]!.entries).toHaveLength(1);
    expect(document.querySelector("[data-drag-indicator]")).toBeNull();
    dnd.destroy();
  });

  it("places a vertical insertion pill when dragging a lane and reorders on drop", () => {
    const board = makeBoard();
    const { boardEl, lane0 } = buildDom(board);
    const applyMutation = vi.fn((mutate: (b: KanbanBoard) => KanbanBoard) =>
      mutate(board),
    );
    const dnd = createKanbanDnd({ board, applyMutation });
    dnd.setBoardElement(boardEl);

    const down = pointerEvent("pointerdown", { clientX: 320, clientY: 60 });
    Object.defineProperty(down, "currentTarget", { value: lane0 });
    dnd.onItemPointerDown("lane-0")(down);

    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 850, clientY: 60 }),
    );
    const indicator = document.querySelector<HTMLElement>(
      "[data-drag-indicator]",
    );
    expect(indicator?.dataset.orientation).toBe("vertical");

    window.dispatchEvent(
      pointerEvent("pointerup", { clientX: 850, clientY: 60 }),
    );
    expect(applyMutation).toHaveBeenCalledTimes(1);
    const reordered = applyMutation.mock.calls[0]![0](board);
    expect(reordered.lanes.map((l) => l.title)).toEqual(["Empty", "To Do"]);
    dnd.destroy();
  });

  it("cleans up on Escape and blur without mutating", () => {
    const board = makeBoard();
    const { boardEl, card0, items } = buildDom(board);
    const applyMutation = vi.fn();
    const dnd = createKanbanDnd({ board, applyMutation });
    dnd.setBoardElement(boardEl);

    const id = items.cards["lane-0"][0]!;
    const down = pointerEvent("pointerdown", { clientX: 330, clientY: 110 });
    Object.defineProperty(down, "currentTarget", { value: card0 });
    dnd.onItemPointerDown(id)(down);
    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 650, clientY: 130 }),
    );
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(document.querySelector("[data-drag-indicator]")).toBeNull();
    expect(document.querySelector("[data-drag-shield]")).toBeNull();
    expect(applyMutation).not.toHaveBeenCalled();

    // Also test blur cancel.
    const down2 = pointerEvent("pointerdown", { clientX: 330, clientY: 110 });
    Object.defineProperty(down2, "currentTarget", { value: card0 });
    dnd.onItemPointerDown(id)(down2);
    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 650, clientY: 130 }),
    );
    window.dispatchEvent(new Event("blur"));
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(applyMutation).not.toHaveBeenCalled();
    dnd.destroy();
  });

  it("expires click suppression if no click follows pointerup", () => {
    vi.useFakeTimers();
    const board = makeBoard();
    const { boardEl, card0, items } = buildDom(board);
    const applyMutation = vi.fn();
    const dnd = createKanbanDnd({ board, applyMutation });
    dnd.setBoardElement(boardEl);

    const id = items.cards["lane-0"][0]!;
    const down = pointerEvent("pointerdown", { clientX: 330, clientY: 110 });
    Object.defineProperty(down, "currentTarget", { value: card0 });
    dnd.onItemPointerDown(id)(down);
    window.dispatchEvent(
      pointerEvent("pointermove", { clientX: 340, clientY: 120 }),
    );
    window.dispatchEvent(
      pointerEvent("pointerup", { clientX: 340, clientY: 120 }),
    );

    vi.runAllTimers();
    const listener = vi.fn();
    window.addEventListener("click", listener);
    window.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener("click", listener);
    dnd.destroy();
  });
});
