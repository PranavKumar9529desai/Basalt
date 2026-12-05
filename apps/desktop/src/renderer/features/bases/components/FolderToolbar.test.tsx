import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandService } from "@workspace/commands";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult } from "../types";
import { FolderToolbar } from "./FolderToolbar";

function makeResult(overrides: Partial<BaseResult> = {}): BaseResult {
  return {
    view: "Default view",
    view_state: {
      sort: [],
      group_by: null,
      order: ["file.name"],
      limit: 0,
      filters: null,
    },
    view_type: "cards",
    view_data: {},
    views: ["Default view"],
    columns: [{ id: "file.name", name: "File name", kind: "text" }],
    all_properties: ["file.name"],
    property_kinds: { "file.name": "text" },
    base_backlinks: 0,
    rows: [],
    summaries: {},
    groups: [],
    errors: [],
    total: 12,
    available: 12,
    shown: 12,
    page: 0,
    page_size: 200,
    has_more: false,
    truncated: false,
    ...overrides,
  };
}

function renderFolderToolbar(
  props: Partial<React.ComponentProps<typeof FolderToolbar>> = {},
) {
  return render(
    <FolderToolbar
      folderPath="projects/sub"
      result={makeResult()}
      search=""
      onSearch={vi.fn()}
      activeViewType="cards"
      activeSort={[]}
      foldersFirst
      onNotice={vi.fn()}
      {...props}
    />,
  );
}

describe("FolderToolbar", () => {
  beforeEach(() => {
    installViewServices({
      openNote: vi.fn(),
      revealFolder: vi.fn(),
      openSearch: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("places Back and Forward to the left of FolderBreadcrumbs inside data-folder-toolbar", () => {
    const { container } = renderFolderToolbar();

    const strip = container.querySelector('[data-folder-toolbar="true"]');
    expect(strip).not.toBeNull();

    const backButton = screen.getByRole("button", { name: "Back" });
    const forwardButton = screen.getByRole("button", { name: "Forward" });
    const breadcrumbs = screen.getByRole("navigation", {
      name: "Folder breadcrumbs",
    });
    const itemCount = screen.getByText("12");
    const newItemButton = screen.getByRole("button", { name: "New item" });
    const viewSortButton = screen.getByRole("button", {
      name: "View and sort",
    });
    const searchButton = screen.getByRole("button", {
      name: "Search this view",
    });
    const moreButton = screen.getByRole("button", {
      name: "More folder actions",
    });

    for (const el of [
      backButton,
      forwardButton,
      breadcrumbs,
      itemCount,
      newItemButton,
      viewSortButton,
      searchButton,
      moreButton,
    ]) {
      expect(strip?.contains(el)).toBe(true);
    }

    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(backButton.compareDocumentPosition(forwardButton) & FOLLOWING).toBe(
      FOLLOWING,
    );
    expect(forwardButton.compareDocumentPosition(breadcrumbs) & FOLLOWING).toBe(
      FOLLOWING,
    );
    expect(backButton).not.toHaveAttribute("title");
    expect(forwardButton).not.toHaveAttribute("title");
  });

  it("disables Back and Forward when navigation is unavailable", () => {
    const executeSpy = vi.spyOn(commandService, "execute");
    renderFolderToolbar({ canGoBack: false, canGoForward: false });

    const backButton = screen.getByRole("button", { name: "Back" });
    const forwardButton = screen.getByRole("button", { name: "Forward" });

    expect(backButton).toBeDisabled();
    expect(forwardButton).toBeDisabled();

    fireEvent.click(backButton);
    fireEvent.click(forwardButton);
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("executes tabs:navigate-back and tabs:navigate-forward when enabled via props", () => {
    const executeSpy = vi
      .spyOn(commandService, "execute")
      .mockReturnValue(true);
    renderFolderToolbar({ canGoBack: true, canGoForward: true });

    const backButton = screen.getByRole("button", { name: "Back" });
    const forwardButton = screen.getByRole("button", { name: "Forward" });

    expect(backButton).toBeEnabled();
    expect(forwardButton).toBeEnabled();

    fireEvent.click(backButton);
    expect(executeSpy).toHaveBeenCalledWith("tabs:navigate-back");

    fireEvent.click(forwardButton);
    expect(executeSpy).toHaveBeenCalledWith("tabs:navigate-forward");
  });

  it("keeps Back and Forward disabled when the owning tab supplies no history even if global commands claim availability", () => {
    const backAction = vi.fn();
    const forwardAction = vi.fn();
    const backDisp = commandService.register({
      id: "tabs:navigate-back",
      name: "Navigate Back",
      category: "Tabs",
      available: () => true,
      action: backAction,
    });
    const forwardDisp = commandService.register({
      id: "tabs:navigate-forward",
      name: "Navigate Forward",
      category: "Tabs",
      available: () => true,
      action: forwardAction,
    });

    try {
      renderFolderToolbar();

      const backButton = screen.getByRole("button", { name: "Back" });
      const forwardButton = screen.getByRole("button", { name: "Forward" });

      expect(backButton).toBeDisabled();
      expect(forwardButton).toBeDisabled();

      fireEvent.click(backButton);
      fireEvent.click(forwardButton);
      expect(backAction).not.toHaveBeenCalled();
      expect(forwardAction).not.toHaveBeenCalled();
    } finally {
      backDisp.dispose();
      forwardDisp.dispose();
    }
  });

  it("keeps each folder tab's Back and Forward state independent when several tabs are open", () => {
    const executeSpy = vi
      .spyOn(commandService, "execute")
      .mockReturnValue(true);

    const { container: olderTab } = renderFolderToolbar({
      canGoBack: false,
      canGoForward: true,
    });
    const { container: newerTab } = renderFolderToolbar({
      canGoBack: true,
      canGoForward: false,
    });

    expect(within(olderTab).getByRole("button", { name: "Back" })).toBeDisabled();
    expect(
      within(olderTab).getByRole("button", { name: "Forward" }),
    ).toBeEnabled();
    expect(within(newerTab).getByRole("button", { name: "Back" })).toBeEnabled();
    expect(
      within(newerTab).getByRole("button", { name: "Forward" }),
    ).toBeDisabled();

    fireEvent.click(within(newerTab).getByRole("button", { name: "Back" }));
    expect(executeSpy).toHaveBeenCalledWith("tabs:navigate-back");

    fireEvent.click(within(olderTab).getByRole("button", { name: "Forward" }));
    expect(executeSpy).toHaveBeenCalledWith("tabs:navigate-forward");
    expect(executeSpy).toHaveBeenCalledTimes(2);
  });

  it("morphs in place into batch selection controls without stacking a second bar", async () => {
    const onClear = vi.fn();
    const onSelectAll = vi.fn();
    const onDelete = vi.fn();
    const onMove = vi.fn();

    const { container } = renderFolderToolbar({
      selection: {
        selectedPaths: ["notes/alpha.md"],
        rows: [
          {
            path: "projects/sub",
            cells: { "file.name": { type: "text", value: "sub" } },
            group: null,
            is_folder: true,
          },
          {
            path: "notes/alpha.md",
            cells: { "file.name": { type: "text", value: "alpha" } },
            group: null,
          },
        ],
        onMove,
        onDelete,
        onClear,
        onSelectAll,
      },
    });

    expect(container.querySelectorAll('[data-folder-toolbar="true"]')).toHaveLength(1);
    expect(
      container.querySelector('[data-folder-toolbar-selection="true"]'),
    ).not.toBeNull();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Folder breadcrumbs" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(onSelectAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Move to…/ }));
    const moveItem = await screen.findByRole("option", { name: "projects/sub" });
    fireEvent.click(moveItem);
    expect(onMove).toHaveBeenCalledWith(["notes/alpha.md"], "projects/sub");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("offers Manual in the View and sort menu and emits manual sort", async () => {
    const onSortChange = vi.fn();
    renderFolderToolbar({ onSortChange });

    fireEvent.click(screen.getByRole("button", { name: "View and sort" }));
    const manualItem = await screen.findByText("Manual");
    fireEvent.click(manualItem);

    expect(onSortChange).toHaveBeenCalledWith([
      { property: "manual", direction: "asc" },
    ]);
  });

  it("supports Reset to default and Save as .base in View and sort menu and disables Folders first in manual sort", async () => {
    const onResetToDefault = vi.fn();
    const onSaveAsBase = vi.fn();
    renderFolderToolbar({
      activeSort: [{ property: "manual", direction: "asc" }],
      foldersFirst: true,
      onResetToDefault,
      onSaveAsBase,
    });

    fireEvent.click(screen.getByRole("button", { name: "View and sort" }));

    const foldersFirst = await screen.findByText("Folders first");
    expect(foldersFirst.closest('[role="menuitemcheckbox"]')).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    fireEvent.click(await screen.findByText("Reset to default"));
    expect(onResetToDefault).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "View and sort" }));
    fireEvent.click(await screen.findByText("Save as .base"));
    expect(onSaveAsBase).toHaveBeenCalledTimes(1);
  });
});
