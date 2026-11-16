import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Ribbon, type RibbonProps } from "./Ribbon";

function makeItems() {
  const onA = vi.fn();
  const onB = vi.fn();
  const items: RibbonProps["topItems"] = [
    { id: "a", icon: <span>A</span>, label: "Item A", onClick: onA },
    { id: "b", icon: <span>B</span>, label: "Item B", onClick: onB },
  ];
  return { items, onA, onB };
}

describe("Ribbon", () => {
  it("dispatches each item's own onClick with its id", () => {
    const { items, onA, onB } = makeItems();
    render(
      <Ribbon
        bandItem={items[0]}
        topItems={items.slice(1)}
        bottomItems={[]}
        activeId={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Item A" }));
    fireEvent.click(screen.getByRole("button", { name: "Item B" }));

    expect(onA).toHaveBeenCalledWith("a");
    expect(onB).toHaveBeenCalledWith("b");
  });
});
