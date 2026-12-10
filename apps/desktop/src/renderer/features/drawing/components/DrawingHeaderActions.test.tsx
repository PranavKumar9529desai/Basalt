import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DrawingHeaderActions } from "./DrawingHeaderActions";

function renderActions() {
  const props = {
    viewMode: "canvas" as const,
    onToggleViewMode: vi.fn(),
    onExportSvg: vi.fn(),
    onExportPng: vi.fn(),
    onZoomToFit: vi.fn(),
    onLoadLibraryFromUrl: vi.fn(),
  };
  render(<DrawingHeaderActions {...props} />);
  return props;
}

describe("DrawingHeaderActions", () => {
  it("opens the menu from its toolbar trigger and runs an item", async () => {
    const props = renderActions();

    fireEvent.click(
      screen.getByRole("button", { name: "Drawing settings" }),
    );

    const svg = screen.getByRole("menuitem", { name: /SVG/ });
    // Group labels render inside their groups without throwing.
    expect(screen.getByText("Drawing")).toBeTruthy();
    expect(screen.getByText("Export")).toBeTruthy();
    expect(screen.getByText("Library")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Raw Markdown/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Load from URL/ })).toBeTruthy();

    fireEvent.click(svg);
    expect(props.onExportSvg).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(document.querySelector("[role='menu']")).toBeNull();
    });
  });

  it("closes the menu on Escape and refocuses the trigger", async () => {
    renderActions();
    const trigger = screen.getByRole("button", {
      name: "Drawing settings",
    });

    fireEvent.click(trigger);
    const item = screen.getByRole("menuitem", { name: /Zoom to fit/ });
    fireEvent.keyDown(item, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await waitFor(() => {
      expect(document.querySelector("[role='menu']")).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });
});
