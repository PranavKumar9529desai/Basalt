import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DockRecentFiles } from "./DockRecentFiles";
import { useRecentsStore } from "../../features/workspace";

describe("<DockRecentFiles />", () => {
  it("lists recent notes newest-first and opens the clicked note", () => {
    useRecentsStore.setState({
      paths: ["notes/new.md", "old.md"],
    });
    const onOpenNote = vi.fn();

    render(<DockRecentFiles onOpenNote={onOpenNote} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("new");
    expect(rows[1]).toHaveTextContent("old");

    fireEvent.click(within(rows[0]).getByRole("button", { name: "new" }));
    expect(onOpenNote).toHaveBeenCalledWith("notes/new.md");
  });

  it("groups rows by parent folder and counts each section", () => {
    useRecentsStore.setState({
      paths: ["notes/a.md", "notes/b.md", "archive/c.md"],
    });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    const notes = screen.getByRole("region", { name: "notes" });
    expect(within(notes).getAllByRole("listitem")).toHaveLength(2);
    const pill = within(notes).getByText("2");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toContain("rounded-full");
    expect(pill.className).toContain("bg-[var(--sat-surface-3)]");
    expect(pill.className).toContain("px-1.5");
    expect(pill.className).toContain("sat-type-micro");
    expect(pill.className).toContain("tabular-nums");

    const archive = screen.getByRole("region", { name: "archive" });
    expect(within(archive).getAllByRole("listitem")).toHaveLength(1);
    expect(within(archive).getByText("1")).toBeInTheDocument();

    expect(screen.getByTestId("recents-count")).toHaveTextContent("3");
  });

  it("labels root-level notes as the vault root section", () => {
    useRecentsStore.setState({ paths: ["root-note.md", "notes/a.md"] });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    const root = screen.getByRole("region", { name: "Vault root" });
    expect(within(root).getAllByRole("listitem")).toHaveLength(1);
    expect(within(root).getByText("root-note")).toBeInTheDocument();
  });

  it("collapses and expands a folder section from its header", () => {
    useRecentsStore.setState({
      paths: ["notes/a.md", "archive/c.md"],
    });

    render(<DockRecentFiles onOpenNote={vi.fn()} />);

    const collapse = screen.getByRole("button", { name: "Collapse notes" });
    expect(collapse).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(collapse);

    const expand = screen.getByRole("button", { name: "Expand notes" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "a" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "archive" })).toBeInTheDocument();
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
