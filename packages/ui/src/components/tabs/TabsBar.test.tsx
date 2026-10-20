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

  it("renders the drag-region spacer between tabs and end controls", () => {
    const { container } = render(<TabsBar tabs={tabs} />);
    const spacer = container.querySelector("[data-tauri-drag-region].flex-1");
    expect(spacer).not.toBeNull();
  });

  it("renders the TabGroupMenu chevron trigger", () => {
    render(<TabsBar tabs={tabs} />);
    const menuBtns = screen.getAllByRole("button", {
      name: "Tab list and group actions",
    });
    expect(menuBtns.length).toBeGreaterThan(0);
  });
});
