// @vitest-environment jsdom
/**
 * Native Bases toolbar, sort/group/properties/view-config surfaces
 * (T39 / #638): agent parity, popover actions, filter/sort patches, focus
 * preservation across toolbar updates, and clean disposal.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import { mountBasesToolbar } from "./toolbar";

const RESULT: BaseResult = {
  view: "Table",
  view_type: "table",
  view_data: {},
  source: "files",
  identity_property: "file.name",
  base_backlinks: 0,
  available: 0,
  page: 0,
  page_size: 100,
  has_more: false,
  views: ["Table"],
  columns: [
    { id: "file.name", name: "Name", kind: "text", editable: false },
    { id: "status", name: "Status", kind: "text", editable: true },
  ],
  properties: [
    {
      id: "file.name",
      label: "Name",
      kind: "text",
      group: "file",
      icon: "file-text",
      editable: false,
      identity: true,
      origin: "builtin",
    },
    {
      id: "status",
      label: "Status",
      kind: "text",
      group: "frontmatter",
      icon: "tag",
      editable: true,
      identity: false,
      origin: "frontmatter",
    },
  ],
  rows: [],
  total: 2,
  shown: 2,
  truncated: false,
  errors: [],
  groups: [],
  summaries: {},
  view_state: {
    filters: null,
    sort: [{ property: "file.name", direction: "asc" }],
    group_by: null,
    order: ["file.name", "status"],
    limit: 100,
  },
  global_filters: null,
};

describe("native Bases toolbar surfaces", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("exposes agent controls, patches sort/filter/view config, and preserves search focus across updates", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const onSearch = vi.fn();
    const newItem = vi.fn(async () => ({ matched: true, partial: false }));
    const handle = mountBasesToolbar(
      {
        path: "notes/tasks.base",
        result: RESULT,
        search: "",
        onSearch,
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch: async (change) => {
          patches.push(change);
        },
        newItem,
        activeViewType: "table",
        activeSort: RESULT.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      },
      container,
    );
    container.appendChild(handle.element);
    await Promise.resolve();

    const snapshot = agent.snapshot();
    const searchToggle = snapshot.find(
      (entry) =>
        entry.component === "toggle" && entry.label === "Search this view",
    );
    expect(searchToggle).toBeDefined();
    const newButton = snapshot.find(
      (entry) => entry.component === "button" && entry.label === "New",
    );
    expect(newButton).toBeDefined();
    await agent.act({
      steps: [{ ref: newButton!.ref, action: "press" }],
    });
    expect(newItem).toHaveBeenCalledTimes(1);

    // Open the search bar, focus its input, and update the toolbar result.
    (handle.element.querySelector(
      'button[aria-label="Search this view"]',
    ) as HTMLButtonElement).click();
    await Promise.resolve();
    const searchInput = handle.element.querySelector<HTMLInputElement>(
      'input[aria-label="Search base"]',
    )!;
    expect(searchInput).not.toBeNull();
    searchInput.focus();
    handle.update({
      path: "notes/tasks.base",
      result: { ...RESULT, total: 3, shown: 3 },
      search: "",
      onSearch,
      onView: vi.fn(),
      onNotice: vi.fn(),
      patch: async (change) => {
        patches.push(change);
      },
      newItem,
      activeViewType: "table",
      activeSort: RESULT.view_state.sort,
      onRefresh: vi.fn(async () => {}),
    });
    expect(document.activeElement).toBe(searchInput);
    searchInput.value = "alpha";
    searchInput.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onSearch).toHaveBeenCalledWith("alpha");
    searchInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(onSearch).toHaveBeenLastCalledWith("");

    // Sort popover toggles/removes and commits sort patches.
    const sortTrigger = [...handle.element.querySelectorAll("button")].find(
      (button) => button.textContent?.startsWith("Sort"),
    )!;
    sortTrigger.click();
    await Promise.resolve();
    const direction = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle sort direction for file.name (currently ascending)"]',
    )!;
    expect(direction).not.toBeNull();
    direction.click();
    expect(patches.at(-1)).toEqual({
      sort: [{ property: "file.name", direction: "desc" }],
    });
    const remove = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove sort Name"]',
    )!;
    remove.click();
    expect(patches.at(-1)).toEqual({ sort: null });

    // Filter builder opens and adds a rule through the shared config patch.
    const filterTrigger = [...handle.element.querySelectorAll("button")].find(
      (button) => button.textContent?.startsWith("Filter"),
    )!;
    filterTrigger.click();
    await Promise.resolve();
    const addFilter = [...document.querySelectorAll("button")].find(
      (button) =>
        button.textContent?.includes("Add filter") &&
        !button.textContent?.includes("group"),
    )!;
    addFilter.click();
    expect(patches.at(-1)).toHaveProperty("filters");

    // View switcher drills into configure and applies the table layout.
    const viewTrigger = [
      ...handle.element.querySelectorAll("button"),
    ].find((button) =>
      button.textContent?.includes("Table") && button.textContent?.length === 5,
    );
    expect(viewTrigger).toBeDefined();
    viewTrigger!.click();
    await Promise.resolve();
    const configure = [...document.querySelectorAll("button")].find((button) =>
      button.getAttribute("aria-label")?.startsWith("Configure"),
    )!;
    configure.click();
    await Promise.resolve();
    const layout = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Layout selector"]',
    )!;
    layout.click();
    await Promise.resolve();
    const tableOption = [...document.querySelectorAll('[role="option"]')].find(
      (option) => option.textContent?.trim() === "Table",
    ) as HTMLButtonElement | undefined;
    expect(tableOption).toBeDefined();
    tableOption!.click();
    expect(patches.at(-1)).toEqual({ view: "Table", view_type: "table" });

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });
});
