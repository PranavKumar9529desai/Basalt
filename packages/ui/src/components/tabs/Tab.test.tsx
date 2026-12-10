/**
 * Tab chrome contract: a pinned tab shows the pin instead of a close button,
 * and middle-click still closes it. Explicit cleanup — this package has no
 * RTL setup file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Tab } from "./Tab";
import type { TabData } from "./types";

function tabData(overrides: Partial<TabData> = {}): TabData {
  return { id: "t1", title: "a.md", isActive: true, ...overrides };
}

describe("Tab", () => {
  afterEach(cleanup);

  it("unpins from the pinned status glyph", () => {
    const onPinToggle = vi.fn();
    render(
      <Tab
        tab={tabData({ isPinned: true })}
        onPinToggle={onPinToggle}
      />,
    );
    fireEvent.click(screen.getByLabelText('Unpin tab "a.md"'));
    expect(onPinToggle).toHaveBeenCalledWith("t1");
  });

  it("closes via a per-tab labelled close button", () => {
    const onClose = vi.fn();
    render(<Tab tab={tabData()} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Close tab "a.md"'));
    expect(onClose).toHaveBeenCalledWith("t1");
  });

  it("closes on middle-click", () => {
    const onClose = vi.fn();
    render(<Tab tab={tabData()} onClose={onClose} />);
    fireEvent(
      screen.getByRole("tab"),
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );
    expect(onClose).toHaveBeenCalledWith("t1");
  });
});
