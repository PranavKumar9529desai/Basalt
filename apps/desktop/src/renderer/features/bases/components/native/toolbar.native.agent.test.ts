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

  it("toggles properties from the properties picker checkbox and reflects the change in place", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const patchGate: { resolve: (() => void) | null } = { resolve: null };
    const handle = mountBasesToolbar(
      {
        path: "notes/tasks.base",
        result: RESULT,
        search: "",
        onSearch: vi.fn(),
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch: (change) => {
          patches.push(change);
          return new Promise<void>((resolve) => {
            patchGate.resolve = resolve;
          });
        },
        newItem: vi.fn(async () => ({ matched: true, partial: false })),
        activeViewType: "table",
        activeSort: RESULT.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      },
      container,
    );
    container.appendChild(handle.element);
    await Promise.resolve();
    const trigger = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Properties"),
    )!;
    trigger.click();
    await Promise.resolve();
    const findOption = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
        (button) => button.textContent?.trim() === label,
      );
    expect(findOption("Name")?.getAttribute("aria-checked")).toBe("true");
    findOption("Name")!.click();
    expect(patches.at(-1)).toEqual({ order: ["status"] });
    expect(findOption("Name")?.getAttribute("aria-checked")).toBe("false");
    expect(
      [...document.querySelectorAll('[role="option"]')].map((option) =>
        option.textContent?.trim(),
      ),
    ).toEqual(["Status", "Name"]);
    expect(document.body.textContent).not.toContain("All properties");

    handle.update({
      path: "notes/tasks.base",
      result: {
        ...RESULT,
        columns: RESULT.columns.filter((column) => column.id !== "file.name"),
        view_state: { ...RESULT.view_state, order: ["status"] },
      },
      search: "",
      onSearch: vi.fn(),
      onView: vi.fn(),
      onNotice: vi.fn(),
      patch: async (change) => {
        patches.push(change);
      },
      newItem: vi.fn(async () => ({ matched: true, partial: false })),
      activeViewType: "table",
      activeSort: RESULT.view_state.sort,
      onRefresh: vi.fn(async () => {}),
    });
    patchGate.resolve?.();
    await Promise.resolve();
    expect(findOption("Name")?.getAttribute("aria-checked")).toBe("false");
    expect(findOption("Status")?.getAttribute("aria-checked")).toBe("true");
    handle.destroy();
  });

  it("renders the Group by row, filters opens a searchable property picker, and patches grouping", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const gates: Array<() => void> = [];
    const patch = (change: ExtendedBaseConfigPatch) => {
      patches.push(change);
      return new Promise<void>((resolve) => gates.push(resolve));
    };
    const initial: BaseResult = {
      ...RESULT,
      properties: [
        ...RESULT.properties,
        {
          id: "file.file",
          label: "File",
          kind: "link",
          group: "file",
          icon: "link",
          editable: false,
          identity: false,
          origin: "builtin",
        },
      ],
    };
    let currentResult = initial;
    const updateResult = (result: BaseResult) => {
      currentResult = result;
      handle.update({
        path: "notes/tasks.base",
        result: currentResult,
        search: "",
        onSearch: vi.fn(),
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch,
        newItem: vi.fn(async () => ({ matched: true, partial: false })),
        activeViewType: "table",
        activeSort: currentResult.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      });
    };
    const handle = mountBasesToolbar(
      {
        path: "notes/tasks.base",
        result: currentResult,
        search: "",
        onSearch: vi.fn(),
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch,
        newItem: vi.fn(async () => ({ matched: true, partial: false })),
        activeViewType: "table",
        activeSort: currentResult.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      },
      container,
    );
    container.appendChild(handle.element);
    await Promise.resolve();

    const groupTrigger = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.startsWith("Group"),
    )!;
    groupTrigger.click();
    await Promise.resolve();
    const groupContent = document.querySelector<HTMLElement>(
      "[data-bases-group-popover]",
    )!;
    expect(groupContent).not.toBeNull();
    expect(groupContent.textContent).toContain("Group by");
    const propertyBtn = groupContent.querySelector<HTMLButtonElement>(
      "button[data-bases-group-property]",
    )!;
    const directionBtn = groupContent.querySelector<HTMLButtonElement>(
      "button[data-bases-group-direction]",
    )!;
    const removeBtn = groupContent.querySelector<HTMLButtonElement>(
      "button[data-bases-group-remove]",
    )!;
    expect(propertyBtn.textContent?.trim()).toBe("Property");
    expect(directionBtn.disabled).toBe(true);
    expect(removeBtn.disabled).toBe(true);

    propertyBtn.click();
    await Promise.resolve();
    const pickerContent = document.querySelector<HTMLElement>(
      "[data-bases-group-property-picker]",
    )!;
    expect(pickerContent).not.toBeNull();
    const searchInput = pickerContent.querySelector<HTMLInputElement>(
      'input[aria-label="Group by property"]',
    )!;
    expect(searchInput).not.toBeNull();
    expect(searchInput.hidden).toBe(false);
    expect(pickerContent.textContent).not.toContain("File");
    searchInput.value = "st";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    const options = [
      ...pickerContent.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ];
    expect(options.some((option) => option.textContent?.includes("Status"))).toBe(true);
    expect(options.some((option) => option.textContent?.includes("Name"))).toBe(false);
    options.find((option) => option.textContent?.includes("Status"))!.click();

    expect(patches.at(-1)).toEqual({
      group_by: { property: "status", direction: "asc" },
    });
    expect(propertyBtn.textContent?.trim()).toBe("Status");
    expect(directionBtn.disabled).toBe(false);
    expect(removeBtn.disabled).toBe(false);
    expect(container.textContent).toContain("(Status)");
    updateResult({
      ...currentResult,
      view_state: {
        ...currentResult.view_state,
        group_by: { property: "status", direction: "asc" },
      },
    });
    gates.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    directionBtn.click();
    expect(patches.at(-1)).toEqual({
      group_by: { property: "status", direction: "desc" },
    });
    expect(directionBtn.textContent?.trim()).toBe("Desc");
    updateResult({
      ...currentResult,
      view_state: {
        ...currentResult.view_state,
        group_by: { property: "status", direction: "desc" },
      },
    });
    gates.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    removeBtn.click();
    expect(patches.at(-1)).toEqual({ group_by: null });
    expect(propertyBtn.textContent?.trim()).toBe("Property");
    expect(directionBtn.disabled).toBe(true);
    expect(removeBtn.disabled).toBe(true);
    updateResult({
      ...currentResult,
      view_state: { ...currentResult.view_state, group_by: null },
    });
    gates.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(container.textContent).not.toContain("(Status)");
    handle.destroy();
  });

  it("lists properties flat in active-then-alphabetical order and keeps file.file out unless active", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const gates: Array<() => void> = [];
    const patch = (change: ExtendedBaseConfigPatch) => {
      patches.push(change);
      return new Promise<void>((resolve) => gates.push(resolve));
    };
    const baseProperties: BaseResult["properties"] = [
      ...RESULT.properties,
      {
        id: "file.file",
        label: "File",
        kind: "link",
        group: "file",
        icon: "link",
        editable: false,
        identity: false,
        origin: "builtin",
      },
      {
        id: "area",
        label: "Area",
        kind: "text",
        group: "frontmatter",
        icon: "tag",
        editable: true,
        identity: false,
        origin: "frontmatter",
      },
      {
        id: "zeta",
        label: "Zeta",
        kind: "text",
        group: "frontmatter",
        icon: "tag",
        editable: true,
        identity: false,
        origin: "frontmatter",
      },
    ];
    const initial: BaseResult = {
      ...RESULT,
      properties: baseProperties,
    };
    let currentResult = initial;
    const updateResult = (result: BaseResult) => {
      currentResult = result;
      handle.update({
        path: "notes/tasks.base",
        result: currentResult,
        search: "",
        onSearch: vi.fn(),
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch,
        newItem: vi.fn(async () => ({ matched: true, partial: false })),
        activeViewType: "table",
        activeSort: currentResult.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      });
    };
    const handle = mountBasesToolbar(
      {
        path: "notes/tasks.base",
        result: currentResult,
        search: "",
        onSearch: vi.fn(),
        onView: vi.fn(),
        onNotice: vi.fn(),
        patch,
        newItem: vi.fn(async () => ({ matched: true, partial: false })),
        activeViewType: "table",
        activeSort: currentResult.view_state.sort,
        onRefresh: vi.fn(async () => {}),
      },
      container,
    );
    container.appendChild(handle.element);
    await Promise.resolve();
    const trigger = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.startsWith("Properties"),
    )!;
    trigger.click();
    await Promise.resolve();
    const labels = () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].map(
        (option) => option.textContent?.trim(),
      );
    const findOption = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
        (option) => option.textContent?.trim() === label,
      );
    expect(labels()).toEqual(["Name", "Status", "Area", "Zeta"]);
    expect(document.body.textContent).not.toContain("All properties");
    expect(document.body.textContent).not.toContain("In view");

    findOption("Name")!.click();
    expect(patches.at(-1)).toEqual({ order: ["status"] });
    expect(findOption("Name")?.getAttribute("aria-checked")).toBe("false");
    expect(labels()).toEqual(["Status", "Area", "Name", "Zeta"]);
    updateResult({
      ...currentResult,
      columns: currentResult.columns.filter((column) => column.id !== "file.name"),
      view_state: { ...currentResult.view_state, order: ["status"] },
    });
    gates.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    updateResult({
      ...currentResult,
      columns: [
        { id: "file.file", name: "File", kind: "link", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ],
      view_state: {
        ...currentResult.view_state,
        order: ["file.file", "status"],
      },
    });
    expect(labels()).toEqual(["File", "Status", "Area", "Name", "Zeta"]);
    expect(findOption("File")?.getAttribute("aria-checked")).toBe("true");
    findOption("File")!.click();
    expect(patches.at(-1)).toEqual({ order: ["status"] });
    expect(findOption("File")).toBeUndefined();
    gates.shift()?.();
    await Promise.resolve();
    handle.destroy();
  });
});
