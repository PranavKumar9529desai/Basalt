/**
 * DockGroupStrip renderer tests (ADR-043) — tab rendering, context menu
 * enabled/disabled per descriptor, and overflow folding past maxVisible.
 * This package has no RTL setup file, so cleanup is explicit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DockGroupStrip, type DockGroupTabItem } from "./DockGroupStrip";

function tab(
  id: string,
  overrides: Partial<DockGroupTabItem> = {},
): DockGroupTabItem {
  return {
    id,
    label: id,
    icon: <span data-testid={`icon-${id}`} />,
    active: false,
    pinned: false,
    ...overrides,
  };
}

const menuItems = (closable = true) => [
  {
    id: "close",
    label: "Close",
    disabled: !closable,
    onSelect: vi.fn(),
  },
  { id: "pin", label: "Pin", onSelect: vi.fn() },
];

describe("DockGroupStrip", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders one icon button per tab with aria-current on the active one", () => {
    render(
      <DockGroupStrip
        tabs={[tab("a", { active: true }), tab("b")]}
        onActivateTab={() => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: "a" }).getAttribute("aria-current"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "b" }).getAttribute("aria-current"),
    ).toBeNull();
  });

  it("shows the context menu on right-click; Close is disabled for closable:false", () => {
    render(
      <DockGroupStrip
        tabs={[
          tab("a", { menuItems: menuItems(false) }),
          tab("b", { menuItems: menuItems(true) }),
        ]}
        onActivateTab={() => {}}
      />,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: "a" }));
    const closeItem = screen.getByRole("menuitem", { name: "Close" });
    expect(closeItem.getAttribute("data-disabled")).not.toBeNull();

    fireEvent.keyDown(closeItem, { key: "Escape" });
    fireEvent.contextMenu(screen.getByRole("button", { name: "b" }));
    expect(
      screen
        .getByRole("menuitem", { name: "Close" })
        .getAttribute("data-disabled"),
    ).toBeNull();
  });

  it("runs a context-menu item's handler on click", () => {
    const onSelect = vi.fn();
    render(
      <DockGroupStrip
        tabs={[
          tab("a", {
            menuItems: [{ id: "pin", label: "Pin", onSelect }],
          }),
        ]}
        onActivateTab={() => {}}
      />,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: "a" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("activates a tab chosen from the overflow menu", () => {
    const onActivate = vi.fn();
    const tabs = Array.from({ length: 10 }, (_, i) => tab(`t${i}`));
    render(
      <DockGroupStrip tabs={tabs} onActivateTab={onActivate} maxVisible={8} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More dock tabs" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "t9" }));
    expect(onActivate).toHaveBeenCalledWith("t9");
  });

  it("folds tabs past maxVisible into the overflow dropdown", () => {
    const tabs = Array.from({ length: 10 }, (_, i) => tab(`t${i}`));
    render(
      <DockGroupStrip tabs={tabs} onActivateTab={() => {}} maxVisible={8} />,
    );
    expect(screen.getByRole("button", { name: "More dock tabs" })).toBeTruthy();
    // 8 inline icons (t8/t9 live in the dropdown; trigger icon has no testid).
    expect(screen.getAllByTestId(/^icon-t/)).toHaveLength(8);
    expect(screen.queryByTestId("icon-t9")).toBeNull();
  });
});
