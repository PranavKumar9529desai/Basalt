import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DockRecentFiles } from "./DockRecentFiles";
import { useRecentsStore } from "../store/recents";

describe("<DockRecentFiles />", () => {
  it("lists recent notes newest-first and opens the clicked note", () => {
    useRecentsStore.setState({
      paths: ["/vault/notes/new.md", "/vault/old.md"],
    });
    const onOpenNote = vi.fn();

    render(<DockRecentFiles onOpenNote={onOpenNote} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("new");
    expect(rows[1]).toHaveTextContent("old");

    fireEvent.click(within(rows[0]).getByRole("button"));
    expect(onOpenNote).toHaveBeenCalledWith("/vault/notes/new.md");
  });

  it("clears the list from the header action", () => {
    useRecentsStore.setState({ paths: ["/vault/a.md"] });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Clear recent files" }),
    );
    expect(useRecentsStore.getState().paths).toEqual([]);
  });

  it("shows the empty state when nothing was opened yet", () => {
    useRecentsStore.setState({ paths: [] });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    expect(screen.getByText("No recent files")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear recent files" }),
    ).not.toBeInTheDocument();
  });
});
