import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DockRecentFiles } from "./DockRecentFiles";

function renderList(
  paths: readonly string[],
  overrides: Partial<Parameters<typeof DockRecentFiles>[0]> = {},
) {
  const props = {
    paths,
    onOpenNote: vi.fn(),
    onClear: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<DockRecentFiles {...props} />) };
}

describe("<DockRecentFiles />", () => {
  it("lists recent notes newest-first and opens the clicked note", () => {
    const { props } = renderList(["notes/new.md", "old.md", "notes/earlier.md"]);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("new");
    expect(rows[0]).toHaveTextContent("notes");
    expect(rows[1]).toHaveTextContent("old");
    expect(rows[2]).toHaveTextContent("earlier");
    expect(screen.getByTestId("recents-count")).toHaveTextContent("3");

    fireEvent.click(within(rows[0]).getByRole("button", { name: "new" }));
    expect(props.onOpenNote).toHaveBeenCalledWith("notes/new.md");
  });

  it("filters out folder:// and view:// virtual URIs from recent files", () => {
    renderList(["folder://Fleeing/Laravel", "notes/a.md", "view://graph"]);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("a");
    expect(screen.queryByText(/folder:\/\//)).not.toBeInTheDocument();
    expect(screen.getByTestId("recents-count")).toHaveTextContent("1");
  });

  it("asks to remove a single recent file without opening it", () => {
    const { props } = renderList(["notes/a.md", "notes/b.md"]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove a from recent files",
      }),
    );

    expect(props.onRemove).toHaveBeenCalledWith("notes/a.md");
    expect(props.onOpenNote).not.toHaveBeenCalled();
  });

  it("asks to clear the list from the header action", () => {
    const { props } = renderList(["a.md"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear recent files" }));
    expect(props.onClear).toHaveBeenCalledTimes(1);
  });

  it("shows the empty state when nothing was opened yet", () => {
    renderList([]);

    expect(screen.getByText("No recent files")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear recent files" }),
    ).not.toBeInTheDocument();
  });
});
