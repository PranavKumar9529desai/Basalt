/* eslint-disable jsx-a11y/prefer-tag-over-role -- fixtures render ARIA roles directly to exercise the virtual list */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaletteVirtualList } from "./PaletteVirtualList";

interface RecordedAnimation {
  key: string | undefined;
  frames: Keyframe[];
}

let recorded: RecordedAnimation[];

function box(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left, y: top, left, top, right: left + width, bottom: top + height,
    width, height, toJSON: () => ({}),
  } as DOMRect;
}

class ResizeObserverStub {
  private cb: ResizeObserverCallback;
  private readonly observed = new Set<Element>();
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(el: Element) {
    if (this.observed.has(el)) return;
    this.observed.add(el);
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
  unobserve(el: Element) {
    this.observed.delete(el);
  }
  disconnect() {
    this.observed.clear();
  }
}

beforeEach(() => {
  recorded = [];
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  // The virtualizer positions rows with an inline transform; jsdom does not
  // lay out, so derive each row's top from that transform for the FLIP reader.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const key = this.getAttribute("data-reflow-key");
    if (key !== null) {
      const match = /translateY\((-?[\d.]+)px\)/.exec(this.getAttribute("style") ?? "");
      return box(0, match ? Number(match[1]) : 0, 600, 40);
    }
    return box(0, 0, 600, 320);
  });
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value(this: Element, frames: Keyframe[]) {
      let resolveFinished: () => void = () => {};
      const finished = new Promise<void>((resolve) => {
        resolveFinished = resolve;
      });
      recorded.push({ key: this.getAttribute("data-reflow-key") ?? undefined, frames });
      return {
        finished,
        cancel: vi.fn(),
        finish: () => resolveFinished(),
      } as unknown as Animation;
    },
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

  it("slides surviving rows on a filter re-rank without touching the virtualizer transform", () => {
    const renderList = (items: string[], selectedIndex = 0) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
      />
    );
    const { rerender } = render(renderList(["a", "b", "c"]));
    expect(recorded).toEqual([]);

    rerender(renderList(["c", "a", "b"]));

    expect(recorded.length).toBeGreaterThan(0);
    expect(recorded.some((entry) => entry.frames[0]?.translate !== undefined)).toBe(true);
    for (const entry of recorded) {
      for (const frame of entry.frames) {
        expect(frame).not.toHaveProperty("transform");
        expect(frame).not.toHaveProperty("width");
        expect(frame).not.toHaveProperty("height");
        expect(frame).not.toHaveProperty("top");
        expect(frame).not.toHaveProperty("left");
        expect(frame).not.toHaveProperty("order");
      }
    }
    const wrappers = screen.getAllByRole("option").map((option) => option.parentElement);
    expect(wrappers.every((wrapper) => wrapper?.style.transform.startsWith("translateY("))).toBe(true);
    expect(document.querySelectorAll("[data-reflow-key]")).toHaveLength(3);
  });

  it("fades a newly relevant row in and drops a removed row without a ghost", () => {
    const renderList = (items: string[]) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
      />
    );
    const { rerender } = render(renderList(["a", "b"]));

    rerender(renderList(["a", "b", "c"]));
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.key).toBe("c");
    expect(recorded[0]?.frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["a", "b", "c"]);

    recorded = [];
    rerender(renderList(["a", "c"]));
    expect(recorded.some((entry) => entry.key === "b")).toBe(false);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["a", "c"]);
  });

  it("can skip reflow for a surface that swaps its result source", () => {
    const renderList = (items: string[]) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
        reflowEnabled={false}
      />
    );
    const { rerender } = render(renderList(["a", "b"]));

    rerender(renderList(["b", "a"]));

    expect(recorded).toEqual([]);
  });

  it("never animates the first open, a resize, a theme/font change or empty results", () => {
    const renderList = (items: string[], maxHeight = 320) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={0}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
        maxHeight={maxHeight}
      />
    );
    const { rerender } = render(renderList(["a", "b", "c"]));
    expect(recorded).toEqual([]);

    document.documentElement.style.setProperty("--sat-font-prose", "monospace");
    rerender(renderList(["a", "b", "c"], 420));
    expect(recorded).toEqual([]);

    rerender(renderList([], 420));
    expect(recorded).toEqual([]);
    expect(screen.getByText("No results found")).toBeDefined();
    document.documentElement.style.removeProperty("--sat-font-prose");
  });

  it("does not add a beat for a selection change while a re-rank is in flight", () => {
    const renderList = (items: string[], selectedIndex: number) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
      />
    );
    const { rerender } = render(renderList(["a", "b", "c"], 0));

    rerender(renderList(["c", "a", "b"], 0));
    const during = recorded.length;
    expect(during).toBeGreaterThan(0);

    rerender(renderList(["c", "a", "b"], 1));
    expect(recorded).toHaveLength(during);
  });

  it("re-renders only the rows whose selection changed", () => {
    const items = ["a", "b", "c", "d"];
    const renderItem = vi.fn(
      (item: string, selected: boolean, optionId: string, select: () => void) => (
        <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>
          {item}
        </button>
      ),
    );
    const onSelect = vi.fn();
    const renderList = (selectedIndex: number) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item}
        renderItem={renderItem}
        onSelect={onSelect}
      />
    );
    const { rerender } = render(renderList(1));
    renderItem.mockClear();

    rerender(renderList(2));

    expect(renderItem.mock.calls.map((call) => call[0])).toEqual(["b", "c"]);
  });

  it("does not reflow on selection changes or scrolling", () => {
    const items = Array.from({ length: 30 }, (_, index) => `item-${index}`);
    const renderList = (selectedIndex: number) => (
      <PaletteVirtualList
        items={items}
        selectedIndex={selectedIndex}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        onSelect={vi.fn()}
      />
    );
    const { rerender } = render(renderList(0));

    rerender(renderList(1));
    expect(recorded).toEqual([]);

    fireEvent.scroll(screen.getByRole("listbox"), { target: { scrollTop: 80 } });
    expect(recorded).toEqual([]);
  });

  it("reports row hover without turning a request-controlled selection change into a scroll", async () => {
    const items = Array.from({ length: 30 }, (_, index) => `item-${index}`);
    const onHoverIndex = vi.fn();
    const originalScrollTo = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollTo",
    );
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      writable: true,
      value: scrollTo,
    });
    try {
      const renderList = (
        selectedIndex: number,
        scrollRequest?: { index: number; token: number } | null,
      ) => (
        <PaletteVirtualList
          items={items}
          selectedIndex={selectedIndex}
          scrollRequest={scrollRequest}
          onHoverIndex={onHoverIndex}
          getItemKey={(item) => item}
          renderItem={(item, selected, optionId, select) => (
            <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
          )}
          onSelect={vi.fn()}
        />
      );
      const { rerender } = render(renderList(0, null));
      scrollTo.mockClear();
      fireEvent.mouseMove(screen.getByRole("option", { name: "item-0" }));
      expect(onHoverIndex).toHaveBeenCalledWith(0);

      // A hover-style selection change with a null request never scrolls.
      rerender(renderList(20, null));
      expect(scrollTo).not.toHaveBeenCalled();

      // A keyboard scroll request brings an offscreen selected row into view.
      rerender(renderList(20, { index: 20, token: 1 }));
      expect(scrollTo).toHaveBeenCalled();
    } finally {
      if (originalScrollTo) {
        Object.defineProperty(HTMLElement.prototype, "scrollTo", originalScrollTo);
      } else {
        delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
      }
    }
  });

  it("renders extra trailing rows inside the listbox selection, hover, click, ARIA, and scroll contract", () => {
    const onSelectExtra = vi.fn();
    const onHoverIndex = vi.fn();
    const scrollIntoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    const renderList = (selectedIndex: number, scrollRequest?: { index: number; token: number }) => (
      <PaletteVirtualList
        items={["alpha", "beta"]}
        selectedIndex={selectedIndex}
        scrollRequest={scrollRequest}
        onHoverIndex={onHoverIndex}
        onSelectExtra={onSelectExtra}
        getItemKey={(item) => item}
        renderItem={(item, selected, optionId, select) => (
          <button type="button" id={optionId} role="option" aria-selected={selected} onClick={select}>{item}</button>
        )}
        extraRows={[
          {
            id: "create-row",
            render: (isSelected, onSelect) => (
              <button
                type="button"
                id="create-row"
                role="option"
                aria-selected={isSelected}
                onClick={(event) => onSelect(event)}
              >
                Create row
              </button>
            ),
          },
        ]}
        onSelect={vi.fn()}
      />
    );
    const { rerender } = render(renderList(2));
    const listbox = screen.getByRole("listbox");
    const create = screen.getByRole("option", { name: "Create row" });
    expect(listbox.getAttribute("aria-activedescendant")).toBe("create-row");
    expect(create.getAttribute("aria-selected")).toBe("true");

    fireEvent.mouseMove(create);
    expect(onHoverIndex).toHaveBeenCalledWith(2);
    fireEvent.click(create);
    expect(onSelectExtra).toHaveBeenCalledWith(0, expect.anything());

    rerender(renderList(2, { index: 2, token: 1 }));
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
