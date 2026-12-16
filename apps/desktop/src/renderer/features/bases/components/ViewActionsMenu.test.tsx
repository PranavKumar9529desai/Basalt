import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ViewActionsMenu } from "./ViewActionsMenu";

describe("ViewActionsMenu agent confirm gating", () => {
  it("gates Delete view with the view name as a destructive item", () => {
    render(
      <ViewActionsMenu
        viewName="Main"
        deleteDisabled={false}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "View actions" }));
    const del = screen.getByRole("menuitem", {
      name: "Delete view",
      hidden: true,
    });

    expect(del.getAttribute("data-agent-confirm")).toBe(
      'Deletes the "Main" view',
    );
    expect(del.getAttribute("data-variant")).toBe("destructive");
  });

  it("offers duplicate/delete view only, with no Export as .base action", () => {
    render(
      <ViewActionsMenu
        viewName="Main"
        deleteDisabled={false}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "View actions" }));
    expect(screen.getByRole("menuitem", { name: "Duplicate view" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Export as \.base/i })).toBeNull();
    expect(screen.queryByText(/Export as \.base/)).toBeNull();
  });
});
