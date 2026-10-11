import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WindowControls } from "./WindowControls";

describe("WindowControls", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders minimize, maximize, and close buttons", () => {
    render(<WindowControls isMaximized={false} />);

    expect(screen.getByRole("button", { name: "Minimize" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Maximize" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Close" })).toBeDefined();
  });

  it("shows Restore aria-label when isMaximized is true", () => {
    render(<WindowControls isMaximized={true} />);

    expect(screen.getByRole("button", { name: "Restore" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Maximize" })).toBeNull();
  });

  it("triggers callbacks on click", () => {
    const onMinimize = vi.fn();
    const onMaximize = vi.fn();
    const onClose = vi.fn();

    render(
      <WindowControls
        isMaximized={false}
        onMinimize={onMinimize}
        onMaximize={onMaximize}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    expect(onMinimize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Maximize" }));
    expect(onMaximize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("applies no-drag app region so window dragging does not capture clicks", () => {
    render(<WindowControls isMaximized={false} />);

    const minBtn = screen.getByRole("button", { name: "Minimize" });
    expect(minBtn.getAttribute("data-app-region")).toBe("no-drag");
  });
});
