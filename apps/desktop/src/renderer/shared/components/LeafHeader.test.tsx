import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewTabInfo } from "@workspace/views";
import { LeafHeader } from "./LeafHeader";
import { createLeaf, useTabsStore } from "../../features/tabs";

const tab: ViewTabInfo = {
  id: "tab:Notes/DSA/Binary Search.md",
  path: "Notes/DSA/Binary Search.md",
  title: "Binary Search.md",
};

describe("LeafHeader", () => {
  beforeEach(() => {
    const leaf = createLeaf();
    useTabsStore.setState({
      tabs: {},
      root: leaf,
      activePaneId: leaf.id,
      persistVersion: 0,
    });
  });

  it("renders the header controls, breadcrumbs, and title", () => {
    const onRevealFolder = vi.fn();
    render(<LeafHeader tab={tab} canRename onRevealFolder={onRevealFolder} />);

    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reading view" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View actions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Folder Notes" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Folder DSA" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Binary Search")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Folder DSA" }));
    expect(onRevealFolder).toHaveBeenCalledWith("Notes/DSA");
  });

  it("hides the drawing extension in the title (.excalidraw.md → base name)", () => {
    const drawTab: ViewTabInfo = {
      id: "tab:Excalidraw/Drawing 2026-09-06 18.21.42.excalidraw.md",
      path: "Excalidraw/Drawing 2026-09-06 18.21.42.excalidraw.md",
      title: "Drawing 2026-09-06 18.21.42.excalidraw.md",
    };
    render(<LeafHeader tab={drawTab} canRename />);
    expect(
      screen.getByRole("button", { name: "Folder Excalidraw" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Drawing 2026-09-06 18.21.42")).toBeInTheDocument();
  });

  it("enters title edit mode on click and commits a rename on Enter", async () => {
    const renameNote = vi.fn().mockResolvedValue({
      ok: true as const,
      path: "Board/Renamed.canvas",
    });
    const canvasTab: ViewTabInfo = {
      id: "tab:Board/Whiteboard.canvas",
      path: "Board/Whiteboard.canvas",
      title: "Whiteboard.canvas",
      viewType: "canvas",
    };
    render(<LeafHeader tab={canvasTab} canRename renameNote={renameNote} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Rename Board / Whiteboard" }),
    );
    const input = screen.getByRole("textbox", { name: "Note title" });
    expect(input).toHaveValue("Whiteboard");
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("button", { name: "Rename Board / Whiteboard" });
    expect(renameNote).toHaveBeenCalledWith(
      {
        id: "tab:Board/Whiteboard.canvas",
        path: "Board/Whiteboard.canvas",
      },
      "Renamed",
    );
  });

  it("allows markdown notes to be renamed directly from the header title", async () => {
    const renameNote = vi.fn().mockResolvedValue({
      ok: true as const,
      path: "Notes/DSA/Dijkstra.md",
    });
    render(<LeafHeader tab={tab} canRename renameNote={renameNote} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Rename Notes / DSA / Binary Search",
      }),
    );
    const input = screen.getByRole("textbox", { name: "Note title" });
    expect(input).toHaveValue("Binary Search");
    fireEvent.change(input, { target: { value: "Dijkstra" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("button", {
      name: "Rename Notes / DSA / Binary Search",
    });
    expect(renameNote).toHaveBeenCalledWith(
      {
        id: "tab:Notes/DSA/Binary Search.md",
        path: "Notes/DSA/Binary Search.md",
      },
      "Dijkstra",
    );
  });

  it("stays display-only without canRename (Shell gates markdown/graph)", () => {
    render(<LeafHeader tab={tab} canRename={false} />);
    expect(
      screen.queryByRole("button", {
        name: "Rename Notes / DSA / Binary Search",
      }),
    ).toBeNull();
    expect(screen.getByText("Binary Search")).toBeInTheDocument();
    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText("DSA")).toBeInTheDocument();
  });

  it("handles back and forward navigation clicks when history is present", () => {
    const tabWithHistory: ViewTabInfo = {
      id: "tab:Notes/B.md",
      path: "Notes/B.md",
      title: "B.md",
    };

    useTabsStore.setState({
      tabs: {
        "tab:Notes/B.md": {
          id: "tab:Notes/B.md",
          path: "Notes/B.md",
          title: "B.md",
          viewType: "markdown",
          isPinned: true,
          isDirty: false,
          createdAt: 100,
          lastAccessedAt: 100,
          history: [
            {
              path: "Notes/A.md",
              title: "A.md",
              viewType: "markdown",
              timestamp: 100,
            },
            {
              path: "Notes/B.md",
              title: "B.md",
              viewType: "markdown",
              timestamp: 101,
            },
          ],
          historyIndex: 1,
        },
      },
    });

    render(<LeafHeader tab={tabWithHistory} canRename />);

    const backBtn = screen.getByRole("button", { name: "Back" });
    expect(backBtn).not.toBeDisabled();
    backBtn.click();

    const updatedTab = useTabsStore.getState().tabs["tab:Notes/B.md"];
    expect(updatedTab.historyIndex).toBe(0);
    expect(updatedTab.path).toBe("Notes/A.md");
  });

  it("renders clean folder breadcrumbs and full dotted folder names for folder:// tabs", () => {
    const folderTab: ViewTabInfo = {
      id: "tab:folder",
      path: "folder://projects/v1.0",
      title: "v1.0",
      viewType: "base",
    };

    render(<LeafHeader tab={folderTab} canRename={false} />);

    expect(
      screen.getByRole("button", { name: "Folder projects" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Folder folder:" })).toBeNull();
    expect(screen.getByText("v1.0")).toBeInTheDocument();
  });
});
