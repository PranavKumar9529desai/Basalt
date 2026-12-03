import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";

import type { BaseResult } from "../types";
import { BasesToolbar } from "./BasesToolbar";

/**
 * Regression: the menu primitive is Base UI's `Menu.Item`, which activates on
 * `onClick`. The toolbar used Radix's `onSelect`, so every menu action — limit,
 * group, filter — was a dead click. Drive the real menus so this can never
 * silently regress again.
 */
function fixture(overrides: Partial<BaseResult> = {}): BaseResult {
  return {
    view: "Default view",
    view_state: {
      sort: [],
      group_by: null,
      order: ["file.name"],
      limit: 0,
      filters: null,
    },
    view_type: "table",
    view_data: {},
    views: ["Default view"],
    columns: [{ id: "file.name", name: "File name", kind: "text" }],
    all_properties: ["file.name", "status"],
    property_kinds: { "file.name": "text", status: "text" },
    base_backlinks: 0,
    rows: [],
    summaries: {},
    groups: [],
    errors: [],
    total: 978,
    available: 978,
    shown: 200,
    page: 0,
    page_size: 200,
    has_more: true,
    truncated: false,
    ...overrides,
  };
}

function renderToolbar(
  patch: (change: unknown) => Promise<void>,
  overrides: Partial<BaseResult> = {},
) {
  render(
    <BasesToolbar
      result={fixture(overrides)}
      search=""
      onSearch={vi.fn()}
      onView={vi.fn()}
      onNotice={vi.fn()}
      patch={patch}
      newItem={vi.fn(async () => ({ matched: true, partial: false }))}
    />,
  );
}

describe("BasesToolbar menu actions", () => {
  afterEach(() => {
    cleanup();
  });
  it("applies a row limit when a menu item is clicked", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "⋯" }));
    fireEvent.click(await screen.findByText("10 rows"));

    expect(patch).toHaveBeenCalledWith({ limit: 10 });
  });

  it("applies grouping when a property is clicked", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "Group" }));
    fireEvent.click(await screen.findByText("file.name"));

    expect(patch).toHaveBeenCalledWith({
      group_by: { property: "file.name", direction: "asc" },
    });
  });

  it("reveals the advanced expression editor and applies the expression", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(await screen.findByText("Advanced expression"));

    const input = screen.getByLabelText("Filter expression");
    fireEvent.change(input, { target: { value: 'status == "done"' } });
    fireEvent.click(screen.getAllByRole("button", { name: "Apply" }).at(-1)!);

    expect(patch).toHaveBeenCalledWith({ filters: 'status == "done"' });
  });

  it("makes a newly chosen sort property primary, not a no-op after file.name", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, {
      view_state: {
        sort: [{ property: "file.name", direction: "asc" }],
        group_by: null,
        order: ["file.name"],
        limit: 0,
        filters: null,
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText(/^status/));

    expect(patch).toHaveBeenCalledWith({
      sort: [
        { property: "status", direction: "asc" },
        { property: "file.name", direction: "asc" },
      ],
    });
  });

  it("toggles an existing sort direction in place", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, {
      view_state: {
        sort: [
          { property: "status", direction: "asc" },
          { property: "file.name", direction: "asc" },
        ],
        group_by: null,
        order: ["file.name"],
        limit: 0,
        filters: null,
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(await screen.findByText(/^status/));

    expect(patch).toHaveBeenCalledWith({
      sort: [
        { property: "status", direction: "desc" },
        { property: "file.name", direction: "asc" },
      ],
    });
  });
});

describe("BasesToolbar folder base header", () => {
  const openNote = vi.fn();
  const revealFolder = vi.fn();
  const openSearch = vi.fn();

  beforeEach(() => {
    openNote.mockReset();
    revealFolder.mockReset();
    openSearch.mockReset();
    installViewServices({
      openNote,
      revealFolder,
      openSearch,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders clickable breadcrumbs on the left and +, View/Sort, Search, and ... on the right", () => {
    render(
      <BasesToolbar
        path="folder://projects/sub"
        result={fixture({ view_type: "cards" })}
        search=""
        onSearch={vi.fn()}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        onNavigateFolder={vi.fn()}
        onCreateNote={vi.fn(async () => {})}
        onCreateFolder={vi.fn(async () => {})}
        onLayoutChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("navigation", { name: "Folder breadcrumbs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Vault" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "projects" })).toBeInTheDocument();
    expect(screen.getByText("sub")).toHaveAttribute("aria-current", "page");

    expect(screen.getByRole("button", { name: "New item" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View and sort" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search this view" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More folder actions" })).toBeInTheDocument();
  });

  it("switches layout between Grid and List and updates sort from View/Sort menu", async () => {
    const onLayoutChange = vi.fn();
    const onSortChange = vi.fn();
    render(
      <BasesToolbar
        path="folder://projects"
        result={fixture({ view_type: "cards" })}
        search=""
        onSearch={vi.fn()}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        activeViewType="cards"
        onLayoutChange={onLayoutChange}
        onSortChange={onSortChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "View and sort" }));
    fireEvent.click(await screen.findByText("List"));
    expect(onLayoutChange).toHaveBeenCalledWith("list");

    fireEvent.click(screen.getByRole("button", { name: "View and sort" }));
    fireEvent.click(await screen.findByText("Last modified"));
    expect(onSortChange).toHaveBeenCalledWith([
      { property: "file.mtime", direction: "asc" },
    ]);
  });

  it("creates a new note or subfolder from the + menu", async () => {
    const onCreateNote = vi.fn(async () => {});
    const onCreateFolder = vi.fn(async () => {});
    render(
      <BasesToolbar
        path="folder://projects"
        result={fixture({ view_type: "cards" })}
        search=""
        onSearch={vi.fn()}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        onCreateNote={onCreateNote}
        onCreateFolder={onCreateFolder}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "New item" }));
    fireEvent.click(await screen.findByText("New note"));
    expect(onCreateNote).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "New item" }));
    fireEvent.click(await screen.findByText("New folder"));
    const input = screen.getByLabelText("Subfolder name");
    fireEvent.change(input, { target: { value: "notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreateFolder).toHaveBeenCalledWith("notes");
  });

  it("toggles inline search and exposes folder actions in the ... More menu", async () => {
    const onSearch = vi.fn();
    const onRefresh = vi.fn();
    render(
      <BasesToolbar
        path="folder://projects/sub"
        result={fixture({ view_type: "cards", backing_base_path: "projects/sub/sub.base" })}
        search=""
        onSearch={onSearch}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Search this view" }));
    const searchInput = screen.getByLabelText("Find in this view");
    fireEvent.change(searchInput, { target: { value: "alpha" } });
    expect(onSearch).toHaveBeenCalledWith("alpha");

    fireEvent.click(screen.getByRole("button", { name: "More folder actions" }));
    fireEvent.click(await screen.findByText("Reveal in file explorer"));
    expect(revealFolder).toHaveBeenCalledWith("projects/sub");

    fireEvent.click(screen.getByRole("button", { name: "More folder actions" }));
    fireEvent.click(await screen.findByText("Open sub.base"));
    expect(openNote).toHaveBeenCalledWith("projects/sub/sub.base", { mode: "current" });
  });
});
