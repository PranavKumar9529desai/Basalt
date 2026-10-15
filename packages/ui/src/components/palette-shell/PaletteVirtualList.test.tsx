import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaletteVirtualList } from "./PaletteVirtualList";

afterEach(cleanup);

describe("PaletteVirtualList", () => {
  it("renders a bounded window for a large item list", () => {
    const items = Array.from({ length: 1000 }, (_, index) => `item-${index}`);
    render(
      <PaletteVirtualList
        items={items}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <option id={optionId} selected={selected} onClick={select}>{item}</option>
        )}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getAllByRole("option").length).toBeLessThan(30);
    expect(screen.getByRole("listbox").getAttribute("aria-activedescendant")).toBe("palette-listbox-item-0");
  });

  it("selects the clicked item and renders empty text", () => {
    const onSelect = vi.fn();
    render(
      <PaletteVirtualList
        items={["one", "two"]}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <option id={optionId} selected={selected} onClick={select}>{item}</option>
        )}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("option", { name: "one" }));
    expect(onSelect).toHaveBeenCalledWith("one");

    cleanup();
    render(
      <PaletteVirtualList
        items={[]}
        selectedIndex={-1}
        getItemKey={(item) => item}
        renderItem={(item) => item}
        onSelect={vi.fn()}
        emptyText="Nothing here"
      />,
    );
    expect(screen.getByText("Nothing here")).toBeDefined();
  });
});
