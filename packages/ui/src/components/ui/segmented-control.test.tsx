import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  createSegmentedControlController,
} from "./segmented-control";

function radio(name: string) {
  return screen.getByRole("radio", { name });
}

describe("SegmentedControl", () => {
  it("checks only the default item and reports the checked state", () => {
    render(
      <SegmentedControl name="layout" defaultValue="grid" aria-label="Layout">
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    expect(radio("Grid").getAttribute("aria-checked")).toBe("true");
    expect(radio("List").getAttribute("aria-checked")).toBe("false");
    expect(radio("Grid").hasAttribute("data-checked")).toBe(true);
  });

  it("checks the pressed item and forwards the change details", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        defaultValue="grid"
        onValueChange={onValueChange}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    fireEvent.click(radio("List"));
    expect(radio("List").getAttribute("aria-checked")).toBe("true");
    expect(radio("Grid").getAttribute("aria-checked")).toBe("false");
    expect(onValueChange).toHaveBeenCalledWith(
      "list",
      expect.objectContaining({ reason: "item-press" }),
    );
  });

  it("swallows the vendor null at the seam", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        value={null}
        onValueChange={onValueChange}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
      </SegmentedControl>,
    );
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("keeps one tab stop on the checked item", () => {
    render(
      <SegmentedControl name="layout" aria-label="Layout" defaultValue="list">
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    expect(radio("Grid").getAttribute("tabindex")).toBe("-1");
    expect(radio("List").getAttribute("tabindex")).toBe("0");
  });

  it("moves and checks with arrow keys, skipping disabled items", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        defaultValue="grid"
        onValueChange={onValueChange}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="table" disabled>
          Table
        </SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    fireEvent.keyDown(radio("Grid"), { key: "ArrowRight" });
    expect(radio("List").getAttribute("aria-checked")).toBe("true");
    expect(radio("Table").getAttribute("aria-checked")).toBe("false");
    expect(onValueChange).toHaveBeenLastCalledWith(
      "list",
      expect.objectContaining({ reason: "list-navigation" }),
    );
  });

  it("does not wrap past the ends with loop={false}", () => {
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        defaultValue="list"
        loop={false}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    fireEvent.keyDown(radio("List"), { key: "ArrowRight" });
    expect(radio("List").getAttribute("aria-checked")).toBe("true");
  });

  it("keeps the current value when the change is canceled", () => {
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        defaultValue="grid"
        onValueChange={(_value, details) => details.cancel()}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    fireEvent.click(radio("List"));
    expect(radio("Grid").getAttribute("aria-checked")).toBe("true");
    expect(radio("List").getAttribute("aria-checked")).toBe("false");
  });

  it("drives the value and focus through a controller", () => {
    const controller = createSegmentedControlController<"grid" | "list">();
    render(
      <SegmentedControl
        name="layout"
        aria-label="Layout"
        defaultValue="grid"
        controller={controller}
      >
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
        <SegmentedControlItem value="list">List</SegmentedControlItem>
      </SegmentedControl>,
    );
    act(() => {
      expect(controller.setValue("list")).toBe(true);
    });
    expect(radio("List").getAttribute("aria-checked")).toBe("true");
    act(() => controller.focus());
    expect(document.activeElement).toBe(radio("List"));
  });

  it("renders the indicator automatically and exposes its measured box", async () => {
    const { container } = render(
      <SegmentedControl name="layout" aria-label="Layout" defaultValue="grid">
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
      </SegmentedControl>,
    );
    await act(async () => {});
    const indicator = container.querySelector(
      '[data-slot="segmented-control-indicator"]',
    ) as HTMLElement | null;
    expect(indicator).not.toBeNull();
    expect(indicator?.hasAttribute("data-visible")).toBe(true);
    expect(
      indicator?.style.getPropertyValue("--segmented-control-indicator-width"),
    ).not.toBe("");
  });

  it("hides the indicator box when nothing is checked", async () => {
    const { container } = render(
      <SegmentedControl name="layout" aria-label="Layout" value={null}>
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
      </SegmentedControl>,
    );
    await act(async () => {});
    const indicator = container.querySelector(
      '[data-slot="segmented-control-indicator"]',
    ) as HTMLElement | null;
    expect(indicator?.hasAttribute("data-visible")).toBe(false);
  });

  it("accepts an explicit indicator instead of adding one", () => {
    const { container } = render(
      <SegmentedControl name="layout" aria-label="Layout" defaultValue="grid">
        <SegmentedControlIndicator />
        <SegmentedControlItem value="grid">Grid</SegmentedControlItem>
      </SegmentedControl>,
    );
    expect(
      container.querySelectorAll('[data-slot="segmented-control-indicator"]'),
    ).toHaveLength(1);
  });
});
