import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DeferredView } from "./DeferredView";
import { useTabsStore } from "../features/tabs";

describe("DeferredView", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: {
        "tab-1": {
          id: "tab-1",
          path: "notes/delayed.md",
          title: "Delayed Note",
          leafType: "markdown",
          isPinned: false,
          isPreview: false,
          isDirty: false,
          isDeferred: true,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
      },
    });
  });

  it("renders deferred placeholder title and message", () => {
    render(<DeferredView tabId="tab-1" title="Delayed Note" />);

    expect(screen.getByText("Delayed Note")).toBeDefined();
    expect(screen.getByText("Click to load view contents")).toBeDefined();
    expect(screen.getByRole("button", { name: "Load View" })).toBeDefined();
  });

  it("calls loadIfDeferred and sets isDeferred to false on click", () => {
    render(<DeferredView tabId="tab-1" title="Delayed Note" />);

    const button = screen.getByRole("button", { name: "Load View" });
    fireEvent.click(button);

    expect(useTabsStore.getState().tabs["tab-1"]?.isDeferred).toBe(false);
  });

});
