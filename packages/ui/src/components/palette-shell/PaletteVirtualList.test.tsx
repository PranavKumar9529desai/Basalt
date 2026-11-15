/* eslint-disable jsx-a11y/prefer-tag-over-role -- fixtures render ARIA roles directly to exercise the virtual list */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaletteVirtualList } from "./PaletteVirtualList";

class ResizeObserverStub {
  private cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(el: Element) {
    this.cb(
      [
        {
          target: el,
          contentRect: el.getBoundingClientRect(),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    width: 600,
    height: 320,
    top: 0,
    left: 0,
    bottom: 320,
    right: 600,
    x: 0,
    y: 0,
    toJSON: () => {},
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    value: 320,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    value: 320,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PaletteVirtualList", () => {
  it("renders a bounded window for a large item list", () => {
    const items = Array.from({ length: 1000 }, (_, index) => `item-${index}`);
    render(
      <PaletteVirtualList
        items={items}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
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
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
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
