import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CardMenu } from "./CardMenu";

function openMenu(actionsName: string) {
  fireEvent.click(screen.getByRole("button", { name: actionsName }));
  return screen.getByRole("menuitem", { name: "Delete", hidden: true });
}

describe("CardMenu agent confirm gating", () => {
  it("gates Delete with the card title and leaves Archive ungated", () => {
    render(
      <CardMenu
        onArchive={vi.fn()}
        onDelete={vi.fn()}
        cardTitle="Plan trip"
      />,
    );

    const del = openMenu('Card actions for "Plan trip"');

    expect(del.getAttribute("data-agent-confirm")).toBe(
      'Deletes the card "Plan trip" permanently',
    );
    expect(del.getAttribute("data-variant")).toBe("destructive");
    const archive = screen.getByRole("menuitem", {
      name: "Archive",
      hidden: true,
    });
    expect(archive.hasAttribute("data-agent-confirm")).toBe(false);
  });

  it("falls back to a generic sentence without a card title", () => {
    render(<CardMenu onArchive={vi.fn()} onDelete={vi.fn()} />);

    const del = openMenu("Card actions");

    expect(del.getAttribute("data-agent-confirm")).toBe(
      "Deletes this card permanently",
    );
  });
});
