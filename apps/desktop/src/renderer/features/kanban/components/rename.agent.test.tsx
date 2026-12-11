/**
 * Agent snapshot seam for kanban rename editors: agent setValue + press
 * of the sr-only submit commits Card, ColumnHeader, and AddCardInput
 * exactly once with trimmed values; Escape cancels; blur and form
 * submit (human Enter) still commit.
 */
import { DndContext } from "@dnd-kit/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { expectChromeLess } from "../../../test/test-utils";
import type { Card as CardModel, Lane } from "../types";
import { AddCardInput } from "./AddCardInput";
import { Card } from "./Card";
import { ColumnHeader } from "./ColumnHeader";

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

async function agentRename(inputLabel: string, submitLabel: string, value: string) {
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
      <DndContext>
        <Card
          id="card-1"
          card={cardModel}
          onToggle={vi.fn()}
          onRename={onRename}
        />
      </DndContext>,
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
    expect(input.className).not.toContain(
      "ring-[var(--sat-accent-primary)]",
    );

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
      <DndContext>
        <Card
          id="card-1"
          card={cardModel}
          onToggle={vi.fn()}
          onRename={onRename}
        />
      </DndContext>,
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
      <DndContext>
        <Card
          id="card-1"
          card={cardModel}
          onToggle={vi.fn()}
          onRename={onRename}
        />
      </DndContext>,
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
});
