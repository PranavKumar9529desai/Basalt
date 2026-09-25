import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeafTabInfo } from "@workspace/views";
import { LeafHeader } from "./LeafHeader";
import { createLeaf, useTabsStore } from "../features/tabs";

const tab: LeafTabInfo = {
  id: "tab:/vault/Notes/DSA/Binary Search.md",
  path: "/vault/Notes/DSA/Binary Search.md",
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

  it("renders the header controls and centered title", () => {
    render(<LeafHeader tab={tab} vaultPath="/vault" canRename />);

    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reading view" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View actions" }),
    ).toBeInTheDocument();
    expect(screen.getByText("DSA / Binary Search")).toBeInTheDocument();
    expect(screen.queryByText("Source mode")).not.toBeInTheDocument();
  });

  it("hides the drawing extension in the title (.excalidraw.md → base name)", () => {
    const drawTab: LeafTabInfo = {
      id: "tab:/vault/Excalidraw/Drawing 2026-09-06 18.21.42.excalidraw.md",
      path: "/vault/Excalidraw/Drawing 2026-09-06 18.21.42.excalidraw.md",
      title: "Drawing 2026-09-06 18.21.42.excalidraw.md",
    };
    render(<LeafHeader tab={drawTab} vaultPath="/vault" canRename />);

    expect(
      screen.getByText("Excalidraw / Drawing 2026-09-06 18.21.42"),
    ).toBeInTheDocument();
  });

  it("enters title edit mode on click and commits a rename on Enter", async () => {
    const renameNote = vi
      .fn()
      .mockResolvedValue({
        ok: true as const,
        path: "/vault/Board/Renamed.canvas",
      });
    const canvasTab: LeafTabInfo = {
      id: "tab:/vault/Board/Whiteboard.canvas",
      path: "/vault/Board/Whiteboard.canvas",
      title: "Whiteboard.canvas",
      leafType: "canvas",
    };
    render(
      <LeafHeader
        tab={canvasTab}
        vaultPath="/vault"
        canRename
        renameNote={renameNote}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Rename Board / Whiteboard" }),
    );
    const input = screen.getByRole("textbox", { name: "Note title" });
    expect(input).toHaveValue("Whiteboard");
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("Board / Whiteboard");
    expect(renameNote).toHaveBeenCalledWith(
      {
        id: "tab:/vault/Board/Whiteboard.canvas",
        path: "/vault/Board/Whiteboard.canvas",
      },
      "Renamed",
    );
  });

  it("stays display-only without canRename (Shell gates markdown/graph)", () => {
    render(<LeafHeader tab={tab} vaultPath="/vault" canRename={false} />);
    expect(
      screen.queryByRole("button", { name: "Rename DSA / Binary Search" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("DSA / Binary Search")).toBeInTheDocument();
  });

  it("handles back and forward navigation clicks when history is present", () => {
    const tabWithHistory: LeafTabInfo = {
      id: "tab:/vault/Notes/B.md",
      path: "/vault/Notes/B.md",
      title: "B.md",
    };

    useTabsStore.setState({
      tabs: {
        "tab:/vault/Notes/B.md": {
          id: "tab:/vault/Notes/B.md",
          path: "/vault/Notes/B.md",
          title: "B.md",
          leafType: "markdown",
          isPinned: true,
          isPreview: false,
          isDirty: false,
          createdAt: 100,
          lastAccessedAt: 100,
          history: [
            {
              path: "/vault/Notes/A.md",
              title: "A.md",
              leafType: "markdown",
              timestamp: 100,
            },
            {
              path: "/vault/Notes/B.md",
              title: "B.md",
              leafType: "markdown",
              timestamp: 101,
            },
          ],
          historyIndex: 1,
        },
      },
    });

    render(<LeafHeader tab={tabWithHistory} vaultPath="/vault" canRename />);

    const backBtn = screen.getByRole("button", { name: "Back" });
    expect(backBtn).not.toBeDisabled();
    backBtn.click();

    const updatedTab = useTabsStore.getState().tabs["tab:/vault/Notes/B.md"];
    expect(updatedTab.historyIndex).toBe(0);
    expect(updatedTab.path).toBe("/vault/Notes/A.md");
  });
});
