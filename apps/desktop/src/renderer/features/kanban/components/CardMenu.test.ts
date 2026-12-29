import { fireEvent, screen } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountNativeCard } from "./native/card";
import { mountNativeCardMenu } from "./native/cardMenu";
import type { Card as CardModel } from "../types";

const cards: CardModel[] = ["One", "Two", "Three"].map((title) => ({
  prefix: "- [ ] ",
  check_char: " ",
  title_raw: title,
  block_id: null,
  metadata: { date: null, time: null, tags: [] },
  lines: [],
}));

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
  document.body.replaceChildren();
});

function mountCard(id: string, card: CardModel, onOpenMenu?: (anchor: HTMLElement) => void) {
  const handle = mountNativeCard({
    id,
    card,
    onToggle: vi.fn(),
    onRename: vi.fn(),
    onOpenMenu,
  });
  document.body.appendChild(handle.element);
  cleanups.push(() => handle.destroy());
  return handle;
}

function mountLiftedMenu(options: Parameters<typeof mountNativeCardMenu>[0]) {
  const handle = mountNativeCardMenu(options);
  cleanups.push(() => handle.destroy());
  return handle;
}

describe("lifted card menu", () => {
  it("mounts no dropdown for N cards and exactly one when opened", () => {
    cards.forEach((card, index) => mountCard(`card-${index}`, card));
    let menuHandle: ReturnType<typeof mountNativeCardMenu> | null = null;
    cards.forEach((card, index) => {
      const handle = mountNativeCard({
        id: `card-click-${index}`,
        card,
        onToggle: vi.fn(),
        onRename: vi.fn(),
        onOpenMenu: (anchor) => {
          menuHandle ??= mountLiftedMenu({
            onArchive: vi.fn(),
            onDelete: vi.fn(),
          });
          menuHandle.open({
            cardId: `card-click-${index}`,
            laneIndex: 0,
            entryIndex: index,
            anchor,
            cardTitle: card.title_raw,
          });
        },
      });
      document.body.appendChild(handle.element);
      cleanups.push(() => handle.destroy());
    });

    expect(screen.queryAllByRole("menuitem", { hidden: true })).toHaveLength(0);

    fireEvent.click(
      screen.getByRole("button", { name: 'Card actions for "Two"' }),
    );

    expect(screen.getAllByRole("menuitem", { hidden: true })).toHaveLength(2);
    expect(
      screen.getByRole("menuitem", { name: "Archive", hidden: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Delete", hidden: true }),
    ).toBeTruthy();
  });

  it("hands the trigger element to the board", () => {
    const onOpenMenu = vi.fn();
    mountCard("card-0", cards[0]!, onOpenMenu);

    const trigger = screen.getByRole("button", {
      name: 'Card actions for "One"',
    });
    fireEvent.click(trigger);

    expect(onOpenMenu).toHaveBeenCalledWith(trigger);
  });

  it("closes before mutating", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const target = {
      cardId: "card-1",
      laneIndex: 0,
      entryIndex: 1,
      anchor,
      cardTitle: "Two",
    };

    const archiveOrder: string[] = [];
    const archiveMenu = mountLiftedMenu({
      onClose: () => archiveOrder.push("close"),
      onArchive: () => archiveOrder.push("archive"),
      onDelete: () => archiveOrder.push("delete"),
    });
    archiveMenu.open(target);
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Archive", hidden: true }),
    );
    expect(archiveOrder.slice(0, 2)).toEqual(["close", "archive"]);

    const deleteOrder: string[] = [];
    const deleteMenu = mountLiftedMenu({
      onClose: () => deleteOrder.push("close"),
      onArchive: () => deleteOrder.push("archive"),
      onDelete: () => deleteOrder.push("delete"),
    });
    deleteMenu.open(target);
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Delete", hidden: true }),
    );
    expect(deleteOrder.slice(0, 2)).toEqual(["close", "delete"]);
    anchor.remove();
  });

  it("gates Delete with the card title and leaves Archive ungated", () => {
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    const menu = mountLiftedMenu({
      onClose: vi.fn(),
      onArchive: vi.fn(),
      onDelete: vi.fn(),
    });
    menu.open({
      cardId: "card-1",
      laneIndex: 0,
      entryIndex: 1,
      anchor,
      cardTitle: "Plan trip",
    });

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
    const menu = mountLiftedMenu({
      onClose: vi.fn(),
      onArchive: vi.fn(),
      onDelete: vi.fn(),
    });
    menu.open({ cardId: "card-1", laneIndex: 0, entryIndex: 1, anchor });

    expect(
      screen
        .getByRole("menuitem", { name: "Delete", hidden: true })
        .getAttribute("data-agent-confirm"),
    ).toBe("Deletes this card permanently");
    anchor.remove();
  });
});
