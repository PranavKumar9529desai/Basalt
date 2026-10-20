// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DockToggleButton } from "./DockToggleButton";

describe("DockToggleButton (Obsidian Parity)", () => {
  it("renders collapsed right dock button and fires onToggle", () => {
    const onToggle = vi.fn();
    render(
      <DockToggleButton
        side="right"
        collapsed={true}
        onToggle={onToggle}
      />,
    );

    const btn = screen.getByRole("button", { name: "Expand right dock" });
    expect(btn).toBeDefined();
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("renders expanded left dock button with aria-pressed true", () => {
    const onToggle = vi.fn();
    render(
      <DockToggleButton
        side="left"
        collapsed={false}
        onToggle={onToggle}
      />,
    );

    const btn = screen.getByRole("button", { name: "Collapse left dock" });
    expect(btn).toBeDefined();
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });
});
