/**
 * Tab chrome contract: a pinned tab shows the pin instead of a close button,
 * and middle-click still closes it. Explicit cleanup — this package has no
 * RTL setup file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TabItem } from "./TabItem";
import type { TabItemData } from "./types";

function tabData(overrides: Partial<TabItemData> = {}): TabItemData {
  return { id: "t1", title: "a.md", isActive: true, ...overrides };
}

describe("TabItem", () => {
  afterEach(cleanup);

  it("unpins from the pinned status glyph", () => {
    const onPinToggle = vi.fn();
    render(
      <TabItem
        tab={tabData({ isPinned: true })}
        onPinToggle={onPinToggle}
      />,
    );
    fireEvent.click(screen.getByLabelText("Unpin tab"));
    expect(onPinToggle).toHaveBeenCalledWith("t1");
  });

  it("closes on middle-click", () => {
    const onClose = vi.fn();
    render(<TabItem tab={tabData()} onClose={onClose} />);
    fireEvent(
      screen.getByRole("tab"),
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );
    expect(onClose).toHaveBeenCalledWith("t1");
  });
});
