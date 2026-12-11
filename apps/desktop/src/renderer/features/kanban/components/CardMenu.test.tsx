import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Card as CardModel } from "../types";
import { Card } from "./Card";
import { CardMenu, type CardMenuTarget } from "./CardMenu";

const cards: CardModel[] = ["One", "Two", "Three"].map((title) => ({
  prefix: "- [ ] ",
  check_char: " ",
  title_raw: title,
  block_id: null,
  metadata: { date: null, time: null, tags: [] },
  lines: [],
}));

function Harness({
  onArchive,
  onDelete,
  onClose,
}: {
  onArchive: (laneIndex: number, entryIndex: number) => void;
  onDelete: (laneIndex: number, entryIndex: number) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<CardMenuTarget | null>(null);
  return (
    <DndContext>
      <SortableContext items={cards.map((_, index) => `card-${index}`)}>
        {cards.map((card, index) => (
          <Card
            key={index}
            id={`card-${index}`}
            card={card}
            onToggle={vi.fn()}
            onRename={vi.fn()}
            onOpenMenu={(anchor) =>
              setTarget({
                cardId: `card-${index}`,
                laneIndex: 0,
                entryIndex: index,
                anchor,
                cardTitle: card.title_raw,
              })
            }
          />
        ))}
      </SortableContext>
      <CardMenu
        target={target}
        onClose={() => {
          onClose();
          setTarget(null);
        }}
        onArchive={onArchive}
        onDelete={onDelete}
      />
    </DndContext>
  );
}

afterEach(cleanup);

describe("lifted card menu", () => {
  it("mounts no dropdown for N cards and exactly one when opened", () => {
    render(<Harness onArchive={vi.fn()} onDelete={vi.fn()} onClose={vi.fn()} />);

    expect(screen.queryAllByRole("menuitem", { hidden: true })).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: 'Card actions for "Two"' }));

    expect(screen.getAllByRole("menuitem", { hidden: true })).toHaveLength(2);
    expect(screen.getByRole("menuitem", { name: "Archive", hidden: true })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Delete", hidden: true })).toBeTruthy();
  });

  it("hands the trigger element to the board", () => {
    const onOpenMenu = vi.fn();
    render(
      <DndContext>
        <Card
          id="card-0"
          card={cards[0]}
          onToggle={vi.fn()}
          onRename={vi.fn()}
          onOpenMenu={onOpenMenu}
        />
      </DndContext>,
    );

    const trigger = screen.getByRole("button", { name: 'Card actions for "One"' });
    fireEvent.click(trigger);

    expect(onOpenMenu).toHaveBeenCalledWith(trigger);
  });

  it("closes before mutating", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const target: CardMenuTarget = {
      cardId: "card-1",
      laneIndex: 0,
      entryIndex: 1,
      anchor,
      cardTitle: "Two",
    };

    function OrderHarness({ order }: { order: string[] }) {
      const [openTarget, setOpenTarget] = useState<CardMenuTarget | null>(target);
      return (
        <CardMenu
          target={openTarget}
          onClose={() => {
            order.push("close");
            setOpenTarget(null);
          }}
          onArchive={() => order.push("archive")}
          onDelete={() => order.push("delete")}
        />
      );
    }

    const archiveOrder: string[] = [];
    const { unmount } = render(<OrderHarness order={archiveOrder} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive", hidden: true }));
    expect(archiveOrder.slice(0, 2)).toEqual(["close", "archive"]);
    unmount();

    const deleteOrder: string[] = [];
    render(<OrderHarness order={deleteOrder} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete", hidden: true }));
    expect(deleteOrder.slice(0, 2)).toEqual(["close", "delete"]);
    anchor.remove();
  });

  it("gates Delete with the card title and leaves Archive ungated", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    render(
      <CardMenu
        target={{ cardId: "card-1", laneIndex: 0, entryIndex: 1, anchor, cardTitle: "Plan trip" }}
        onClose={vi.fn()}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const del = screen.getByRole("menuitem", { name: "Delete", hidden: true });
    expect(del.getAttribute("data-agent-confirm")).toBe(
      'Deletes the card "Plan trip" permanently',
    );
    expect(del.getAttribute("data-variant")).toBe("destructive");
    expect(
      screen
        .getByRole("menuitem", { name: "Archive", hidden: true })
        .hasAttribute("data-agent-confirm"),
    ).toBe(false);
    anchor.remove();
  });

  it("falls back to a generic sentence without a card title", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    render(
      <CardMenu
        target={{ cardId: "card-1", laneIndex: 0, entryIndex: 1, anchor }}
        onClose={vi.fn()}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(
      screen
        .getByRole("menuitem", { name: "Delete", hidden: true })
        .getAttribute("data-agent-confirm"),
    ).toBe("Deletes this card permanently");
    anchor.remove();
  });
});
