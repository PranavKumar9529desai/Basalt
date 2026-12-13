/**
 * Agent snapshot seam for kanban rename editors: agent setValue + press
 * of the sr-only submit commits Card, ColumnHeader, and AddCardInput
 * exactly once with trimmed values; Escape cancels; blur and form
 * submit (human Enter) still commit. The drag activator guard, midpoint
 * insertion, unmount cleanup, and cross-lane lane rendering sit at the end.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { expectChromeLess } from "../../../test/test-utils";
import { useKanbanDnd } from "../hooks/useKanbanDnd";
import type { Card as CardModel, KanbanBoard, Lane } from "../types";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import { ColumnHeader } from "./ColumnHeader";
import { Lane as LaneView } from "./Lane";

const agent = createAgent();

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
  afterEach(() => {
    cleanup();
  });

  it("commits a card rename via agent setValue + press", async () => {
    const onRename = vi.fn();
    render(
      <Card
        id="card-1"
        card={cardModel}
        onToggle={vi.fn()}
        onRename={onRename}
      />,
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
    render(
      <ColumnHeader
        lane={laneModel}
        laneIndex={0}
        onRenameLane={onRenameLane}
        onRemoveLane={vi.fn()}
      />,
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
    render(<AddCardInput onAdd={onAdd} laneTitle="To Do" />);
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
    render(
      <Card
        id="card-1"
        card={cardModel}
        onToggle={vi.fn()}
        onRename={onRename}
      />,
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

  it("form submit commits a lane rename (human Enter path)", () => {
    const onRenameLane = vi.fn();
    render(
      <ColumnHeader
        lane={laneModel}
        laneIndex={2}
        onRenameLane={onRenameLane}
        onRemoveLane={vi.fn()}
      />,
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
    render(
      <Card
        id="card-1"
        card={cardModel}
        onToggle={vi.fn()}
        onRename={onRename}
      />,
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
    // Null block ids keep the positional card ids (`card-<lane>-<entry>`).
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

  function DragHarness({ board }: { board: KanbanBoard }) {
    const dnd = useKanbanDnd({ board, applyMutation: vi.fn() });
    return (
      <div>
        <div
          data-testid="activator"
          onPointerDown={dnd.onItemPointerDown("card-0-0")}
        >
          <Input aria-label="Rename activator" />
          <Button type="button" data-no-drag>
            Rename trigger
          </Button>
          <span>Card surface</span>
        </div>
        <div data-testid="active-id">{dnd.activeId ?? "none"}</div>
        <div data-testid="items">{JSON.stringify(dnd.items.cards)}</div>
        <div data-kanban-card-id="card-1-0" data-testid="over-card">
          Ship v0.1
        </div>
        {dnd.activeDrag && (
          <div ref={dnd.previewRef} data-testid="preview">
            dragging
          </div>
        )}
      </div>
    );
  }

  it("renders a cross-lane dragged card in the target lane", () => {
    const board = makeDragBoard();
    const onToggle = vi.fn();
    render(
      <LaneView
        id="lane-1"
        lane={board.lanes[1]}
        board={board}
        cardIds={["card-0-0", "card-1-0"]}
        overLaneId={null}
        onToggle={onToggle}
        onRename={vi.fn()}
        onRenameLane={vi.fn()}
        onRemoveLane={vi.fn()}
        onAddCard={vi.fn()}
        onOpenCardMenu={vi.fn()}
        hideDates={false}
        hideTags={false}
        laneWidth={280}
      />,
    );

    expect(screen.getByRole("button", { name: "Buy milk" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: 'Mark complete "Buy milk"' }),
    );
    // Origin indices (lane 0), not the lane the card is visiting.
    expect(onToggle).toHaveBeenCalledWith(0, 0);
  });

  it("guards rename controls, inserts past the midpoint, and cleans up on unmount", () => {
    const { unmount } = render(<DragHarness board={makeDragBoard()} />);
    const overCard = screen.getByTestId("over-card");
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
    document.elementsFromPoint = () => [overCard];

    const down = { button: 0, clientX: 0, clientY: 0 };
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Rename trigger" }),
      down,
    );
    fireEvent.pointerMove(window, { clientX: 30, clientY: 30 });
    expect(screen.getByTestId("active-id").textContent).toBe("none");

    fireEvent.pointerDown(screen.getByLabelText("Rename activator"), down);
    fireEvent.pointerMove(window, { clientX: 30, clientY: 30 });
    expect(screen.getByTestId("active-id").textContent).toBe("none");

    fireEvent.pointerDown(screen.getByText("Card surface"), down);
    // Past the over card's midpoint (120), short of its bottom edge (140).
    fireEvent.pointerMove(window, { clientX: 10, clientY: 130 });
    expect(screen.getByTestId("active-id").textContent).toBe("card-0-0");
    const preview = screen.getByTestId("preview") as HTMLDivElement;
    expect(preview.style.width).toBe("0px");
    expect(preview.style.transform).toBe("translate3d(10px, 130px, 0)");
    expect(screen.getByTestId("items").textContent).toContain(
      '"lane-1":["card-1-0","card-0-0"]',
    );
    expect(document.body.style.userSelect).toBe("none");

    // Back above the midpoint: the card lands before the over card.
    fireEvent.pointerMove(window, { clientX: 10, clientY: 110 });
    expect(screen.getByTestId("items").textContent).toContain(
      '"lane-1":["card-0-0","card-1-0"]',
    );

    unmount();
    expect(document.body.style.userSelect).toBe("");
    fireEvent.pointerMove(window, { clientX: 10, clientY: 10 });
    expect(document.body.style.userSelect).toBe("");
    document.elementsFromPoint = () => [];
  });
});
