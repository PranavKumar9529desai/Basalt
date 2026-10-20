// @vitest-environment jsdom
import { describe, expect, it, vi, beforeAll } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TabsBar } from "./TabsBar";
import type { TabItemData } from "./types";

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

describe("TabsBar (Obsidian Parity)", () => {
  const tabs: TabItemData[] = [
    { id: "tab-1", title: "Note 1", isActive: true },
    { id: "tab-2", title: "Note 2", isActive: false },
    { id: "tab-3", title: "Note 3", isPinned: true },
  ];

  it("renders all tabs without artificial hiding", () => {
    const { container } = render(<TabsBar tabs={tabs} />);
    expect(container.querySelector('[data-tab-id="tab-1"]')).not.toBeNull();
    expect(container.querySelector('[data-tab-id="tab-2"]')).not.toBeNull();
    expect(container.querySelector('[data-tab-id="tab-3"]')).not.toBeNull();
  });

  it("calls onSelectTab when an inactive tab is clicked", () => {
    const onSelect = vi.fn();
    const { container } = render(<TabsBar tabs={tabs} onSelectTab={onSelect} />);

    const tab2 = container.querySelector('[data-tab-id="tab-2"]');
    expect(tab2).not.toBeNull();
    fireEvent.click(tab2!);
    expect(onSelect).toHaveBeenCalledWith("tab-2");
  });
  it("calls onCloseTab when close button is clicked on an unpinned tab", () => {
    const onClose = vi.fn();
    const { container } = render(<TabsBar tabs={tabs} onCloseTab={onClose} />);

    const tab1 = container.querySelector('[data-tab-id="tab-1"]');
    const closeBtn = tab1?.querySelector('button[aria-label="Close tab"]');
    expect(closeBtn).not.toBeNull();
    fireEvent.click(closeBtn!);
    expect(onClose).toHaveBeenCalledWith("tab-1");
  });
  it("renders the new tab button and fires onNewTab when clicked", () => {
    const onNewTab = vi.fn();
    render(<TabsBar tabs={tabs} onNewTab={onNewTab} />);

    const newTabBtns = screen.getAllByRole("button", { name: "New tab" });
    expect(newTabBtns.length).toBeGreaterThan(0);
    fireEvent.click(newTabBtns[0]);
    expect(onNewTab).toHaveBeenCalledTimes(1);
  });
  it("scrolls overflowing tabs on horizontal or vertical wheel input", () => {
    const { container } = render(<TabsBar tabs={tabs} />);
    const scroller = container.querySelector<HTMLElement>(".overflow-x-auto");
    expect(scroller).not.toBeNull();
    fireEvent.wheel(scroller!, { deltaY: 40 });
    expect(scroller!.scrollLeft).toBe(40);
    fireEvent.wheel(scroller!, { deltaX: 20, deltaY: 0 });
    expect(scroller!.scrollLeft).toBe(60);
  });
  it("repositions tab separators after horizontal scrolling", () => {
    const { container } = render(<TabsBar tabs={tabs} />);
    const scroller = container.querySelector<HTMLElement>(".overflow-x-auto")!;
    const tab2 = container.querySelector<HTMLElement>('[data-tab-id="tab-2"]')!;
    const tab3 = container.querySelector<HTMLElement>('[data-tab-id="tab-3"]')!;
    const rect = (left: number, right: number): DOMRect =>
      ({
        left,
        right,
        top: 0,
        bottom: 34,
        width: right - left,
        height: 34,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const tab2Rect = vi
      .spyOn(tab2, "getBoundingClientRect")
      .mockImplementation(() =>
        rect(100 - scroller.scrollLeft, 200 - scroller.scrollLeft),
      );
    vi.spyOn(tab3, "getBoundingClientRect").mockImplementation(() =>
      rect(200 - scroller.scrollLeft, 300 - scroller.scrollLeft),
    );
    const separatorLeft = () =>
      container.querySelector<HTMLElement>(".pointer-events-none span")?.style.left;
    fireEvent.scroll(scroller);
    expect(tab2Rect).toHaveBeenCalled();
    expect(separatorLeft()).toBe("200px");

    scroller.scrollLeft = 20;
    fireEvent.scroll(scroller);
    expect(separatorLeft()).toBe("180px");
  });


  it("drops a tab after the last tab when dropped in blank bar space", () => {
    const onTabDrop = vi.fn();
    const { container } = render(<TabsBar tabs={tabs} onTabDrop={onTabDrop} />);
    const spacer = container.querySelector<HTMLElement>("[data-tauri-drag-region].flex-1");
    expect(spacer).not.toBeNull();
    fireEvent.drop(spacer!, {
      dataTransfer: { types: ["application/x-basalt-tab"] },
    });
    expect(onTabDrop).toHaveBeenCalledWith("tab-3", expect.anything(), "right");
  });

  it("keeps the new-tab button available when no tabs are open", () => {
    const { container } = render(<TabsBar tabs={[]} onNewTab={vi.fn()} />);
    expect(container.querySelector('button[aria-label="New tab"]')).not.toBeNull();
  });

  it("opens the tab list and invokes the implemented close-all action", () => {
    const onCloseAllTabs = vi.fn();
    const { container } = render(
      <TabsBar tabs={tabs} onCloseAllTabs={onCloseAllTabs} />,
    );
    fireEvent.click(container.querySelector('button[aria-haspopup="menu"]')!);
    expect(screen.queryByText("Stack tabs")).toBeNull();
    expect(screen.queryByText(/Bookmark/)).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close all" }));
    expect(onCloseAllTabs).toHaveBeenCalledTimes(1);
  });


  it("renders the drag-region spacer between tabs and end controls", () => {
    const { container } = render(<TabsBar tabs={tabs} />);
    const spacer = container.querySelector("[data-tauri-drag-region].flex-1");
    expect(spacer).not.toBeNull();
  });

  it("renders the TabGroupMenu chevron trigger", () => {
    render(<TabsBar tabs={tabs} />);
    const menuBtns = screen.getAllByRole("button", {
      name: "Tab list",
    });
    expect(menuBtns.length).toBeGreaterThan(0);
  });
});
