import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DockRecentFiles } from "./DockRecentFiles";
import { useRecentsStore } from "../../features/workspace";

describe("<DockRecentFiles />", () => {
  it("lists recent notes newest-first in flat chronological order and opens the clicked note", () => {
    useRecentsStore.setState({
      paths: ["notes/new.md", "old.md", "notes/earlier.md"],
    });
    const onOpenNote = vi.fn();

    render(<DockRecentFiles onOpenNote={onOpenNote} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("new");
    expect(rows[0]).toHaveTextContent("notes");
    expect(rows[1]).toHaveTextContent("old");
    expect(rows[2]).toHaveTextContent("earlier");
    expect(screen.getByTestId("recents-count")).toHaveTextContent("3");

    fireEvent.click(within(rows[0]).getByRole("button", { name: "new" }));
    expect(onOpenNote).toHaveBeenCalledWith("notes/new.md");
  });

  it("filters out folder:// and view:// virtual URIs from recent files", () => {
    useRecentsStore.setState({
      paths: ["folder://Fleeing/Laravel", "notes/a.md", "view://graph"],
    });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("a");
    expect(screen.queryByText(/folder:\/\//)).not.toBeInTheDocument();
    expect(screen.getByTestId("recents-count")).toHaveTextContent("1");
  });

  it("removes a single recent file without opening it", () => {
    useRecentsStore.setState({
      paths: ["notes/a.md", "notes/b.md"],
    });
    const onOpenNote = vi.fn();

    render(<DockRecentFiles onOpenNote={onOpenNote} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove a from recent files",
      }),
    );

    expect(useRecentsStore.getState().paths).toEqual(["notes/b.md"]);
    expect(onOpenNote).not.toHaveBeenCalled();
    expect(screen.queryByText("a")).not.toBeInTheDocument();
    expect(screen.getByTestId("recents-count")).toHaveTextContent("1");
  });

  it("clears the list from the header action", () => {
    useRecentsStore.setState({ paths: ["a.md"] });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear recent files" }));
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
