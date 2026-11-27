import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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
    viewState: {
      sort: [],
      groupBy: null,
      order: ["file.name"],
      limit: 0,
      filters: null,
    },
    viewType: "table",
    viewData: {},
    views: ["Default view"],
    columns: [{ id: "file.name", name: "File name", kind: "text" }],
    allProperties: ["file.name", "status"],
    propertyKinds: { "file.name": "text", status: "text" },
    baseBacklinks: 0,
    rows: [],
    summaries: {},
    groups: [],
    errors: [],
    total: 978,
    available: 978,
    shown: 200,
    page: 0,
    pageSize: 200,
    hasMore: true,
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
      viewState: {
        sort: [{ property: "file.name", direction: "asc" }],
        groupBy: null,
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
      viewState: {
        sort: [
          { property: "status", direction: "asc" },
          { property: "file.name", direction: "asc" },
        ],
        groupBy: null,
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
