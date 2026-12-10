import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileTreeNode } from "./FileTreeNode";
import type { FileNode } from "./types";

describe("FileTreeNode", () => {
  afterEach(() => {
    cleanup();
  });

  const defaultProps = {
    isOpen: false,
    isSelected: false,
    onFileClick: vi.fn(),
    onFolderToggle: vi.fn(),
    start: 0,
  };

  it("renders a folder with folder icon and full name", () => {
    const node: FileNode = {
      id: "folder-1",
      name: "My Folder",
      isFolder: true,
      depth: 0,
    };

    const { container } = render(
      <FileTreeNode {...defaultProps} node={node} />,
    );
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("folder");
    expect(within(item).getByText("My Folder")).toBeDefined();
    expect(container.querySelector("svg")).toBeDefined();
  });

  it("renders a standard markdown note with stripped extension", () => {
    const node: FileNode = {
      id: "note-1",
      name: "Daily Note.md",
      isFolder: false,
      depth: 1,
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("markdown");
    expect(within(item).getByText("Daily Note")).toBeDefined();
  });

  it("renders a canvas document with canvas leafKind and icon", () => {
    const node: FileNode = {
      id: "canvas-1",
      name: "Project Plan.canvas",
      isFolder: false,
      depth: 0,
      leafKind: "canvas",
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("canvas");
    expect(within(item).getByText("Project Plan")).toBeDefined();
  });

  it("renders a canvas document detected by .canvas extension even without leafKind", () => {
    const node: FileNode = {
      id: "canvas-2",
      name: "System Design.canvas",
      isFolder: false,
      depth: 0,
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("canvas");
    expect(within(item).getByText("System Design")).toBeDefined();
  });

  it("renders a drawing document with drawing leafKind and icon", () => {
    const node: FileNode = {
      id: "drawing-1",
      name: "Architecture Diagram.excalidraw.md",
      isFolder: false,
      depth: 0,
      leafKind: "drawing",
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("drawing");
    expect(within(item).getByText("Architecture Diagram")).toBeDefined();
  });

  it("renders a drawing document with .md extension when leafKind is drawing", () => {
    const node: FileNode = {
      id: "drawing-2",
      name: "Whiteboard.md",
      isFolder: false,
      depth: 0,
      leafKind: "drawing",
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("drawing");
    expect(within(item).getByText("Whiteboard")).toBeDefined();
  });

  it("renders a kanban board with kanban leafKind and icon", () => {
    const node: FileNode = {
      id: "kanban-1",
      name: "Sprint 42.md",
      isFolder: false,
      depth: 0,
      leafKind: "kanban",
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("kanban");
    expect(within(item).getByText("Sprint 42")).toBeDefined();
  });

  it("renders a calendar document with calendar leafKind and icon", () => {
    const node: FileNode = {
      id: "cal-1",
      name: "Team Schedule.md",
      isFolder: false,
      depth: 0,
      leafKind: "calendar",
    };

    render(<FileTreeNode {...defaultProps} node={node} />);
    const item = screen.getByRole("treeitem");
    expect(item.getAttribute("data-leaf-kind")).toBe("calendar");
    expect(within(item).getByText("Team Schedule")).toBeDefined();
  });

  it("rotates the folder chevron with Obsidian's 100ms ease-in-out", () => {
    const node: FileNode = {
      id: "folder-2",
      name: "Expanded",
      isFolder: true,
      depth: 0,
    };

    const { container } = render(
      <FileTreeNode {...defaultProps} node={node} isOpen />,
    );
    const chevron = container.querySelector("svg");
    expect(chevron?.getAttribute("class")).toContain("rotate-90");
    expect(chevron?.getAttribute("class")).toContain("duration-100");
  });

  it("toggles expand/collapse on chevron click without calling onFileClick, and calls onFileClick on folder name click", () => {
    const onFileClick = vi.fn();
    const onFolderToggle = vi.fn();
    const onAuxClick = vi.fn();
    const node: FileNode = {
      id: "folder-3",
      name: "Projects",
      isFolder: true,
      depth: 0,
    };

    const { container } = render(
      <FileTreeNode
        {...defaultProps}
        node={node}
        onFileClick={onFileClick}
        onFolderToggle={onFolderToggle}
        onAuxClick={onAuxClick}
      />,
    );

    const chevronBtn = container.querySelector(
      "[data-folder-chevron]",
    ) as HTMLElement;
    expect(chevronBtn).not.toBeNull();
    fireEvent.click(chevronBtn);
    expect(onFolderToggle).toHaveBeenCalledTimes(1);
    expect(onFileClick).not.toHaveBeenCalled();

    const item = within(container).getByRole("treeitem");
    fireEvent.click(within(item).getByText("Projects"));
    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFolderToggle).toHaveBeenCalledTimes(1);

    fireEvent(item, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(onAuxClick).toHaveBeenCalledTimes(1);
  });
});
