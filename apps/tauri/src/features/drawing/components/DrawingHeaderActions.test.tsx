import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DrawingHeaderActions } from "./DrawingHeaderActions";

/**
 * Regression: DropdownMenuLabel wraps Base UI Menu.GroupLabel, which throws
 * `MenuGroupRootContext is missing` (crashing the pane through the error
 * boundary) when rendered outside a Menu.Group. Opening the settings
 * dropdown must render both label groups without throwing.
 */
describe("DrawingHeaderActions settings dropdown", () => {
  it("opens without crashing and renders every group label and item", async () => {
    render(
      <DrawingHeaderActions
        viewMode="canvas"
        onToggleViewMode={vi.fn()}
        onExportSvg={vi.fn()}
        onExportPng={vi.fn()}
        onZoomToFit={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Drawing settings" }),
    );
    expect(await screen.findByText("Drawing")).toBeInTheDocument();
    expect(screen.getByText("Raw Markdown")).toBeInTheDocument();
    expect(screen.getByText("Zoom to fit")).toBeInTheDocument();
    expect(screen.getByText("Export")).toBeInTheDocument();
    expect(screen.getByText("SVG")).toBeInTheDocument();
    expect(screen.getByText("PNG")).toBeInTheDocument();
  });
});
