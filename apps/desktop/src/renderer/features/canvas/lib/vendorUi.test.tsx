// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VendorContextMenu,
  VendorContextMenuContent,
  VendorContextMenuItem,
  VendorTooltip,
  VendorTooltipContent,
  VendorTooltipTrigger,
} from "./vendorUi";

describe("vendorUi", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows tooltip content on hover/focus from the group trigger wrapper", () => {
    act(() => {
      root.render(
        <VendorTooltip>
          <VendorTooltipTrigger>
            <button type="button">Hover</button>
          </VendorTooltipTrigger>
          <VendorTooltipContent>Save note</VendorTooltipContent>
        </VendorTooltip>,
      );
    });
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("group");
    const tooltip = container.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe("Save note");
    expect(tooltip?.className).toContain("group-hover:opacity-100");
    expect(tooltip?.className).toContain("group-focus-within:opacity-100");
  });

  it("dismisses on Escape and outside mousedown but keeps open on inside mousedown", () => {
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <VendorContextMenu
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            onOpenChange(next);
          }}
        >
          <VendorContextMenuContent>
            <VendorContextMenuItem>Rename</VendorContextMenuItem>
          </VendorContextMenuContent>
        </VendorContextMenu>
      );
    }
    act(() => root.render(<Harness />));
    const menu = container.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();

    const item = container.querySelector('[role="menuitem"]') as HTMLElement;
    act(() => {
      item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(container.querySelector('[role="menu"]')).not.toBeNull();

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[role="menu"]')).toBeNull();

    // Fresh Harness instance starts open; remount to reset local state.
    act(() => root.unmount());
    root = createRoot(container);
    onOpenChange.mockClear();
    act(() => root.render(<Harness />));
    expect(container.querySelector('[role="menu"]')).not.toBeNull();
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    act(() => {
      outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('[role="menu"]')).toBeNull();
    outside.remove();
  });
});
