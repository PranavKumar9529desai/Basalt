import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";

import type { BaseResult } from "../types";
import { BasesToolbar } from "./BasesToolbar";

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
    view_type: "cards",
    view_data: {},
    source: "files",
    views: ["Default view", "Table view"],
    columns: [{ id: "file.name", name: "File name", kind: "text", editable: false }],
    properties: [
      { id: "file.name", label: "File name", kind: "text", group: "file", icon: "file-text", editable: false, identity: true, origin: "builtin" },
      { id: "status", label: "Status", kind: "text", group: "frontmatter", icon: "type", editable: true, identity: false, origin: "frontmatter" },
    ],
    identity_property: "file.name",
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
      path="notes/tasks.base"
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

describe("BasesToolbar unified controls", () => {
  beforeEach(() => {
    installViewServices({
      openNote: vi.fn(),
      revealFolder: vi.fn(),
      openSearch: vi.fn(),
      listFolders: () => ["projects", "projects/basalt", "notes"],
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows honest result counts in the top toolbar", () => {
    renderToolbar(vi.fn(async () => {}), { truncated: true, shown: 50, total: 978 });
    expect(screen.getByText("Showing 50 of 978")).toBeInTheDocument();
  });

  it("opens View Switcher, drills into Configure view, and switches layout", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    const drillButtons = await screen.findAllByRole("button", { name: /Configure/i });
    fireEvent.click(drillButtons[0]);

    fireEvent.click(await screen.findByRole("button", { name: "Layout selector" }));
    fireEvent.click(await screen.findByText("Table"));

    expect(patch).toHaveBeenCalledWith({
      view: "Default view",
      view_type: "table",
    });
  });

  it("switches the base source between files and tasks in Configure view", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    const drillButtons = await screen.findAllByRole("button", { name: /Configure/i });
    fireEvent.click(drillButtons[0]);

    const tasks = await screen.findByRole("radio", { name: "Tasks" });
    expect(screen.getByRole("radio", { name: "Files" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(tasks);
    expect(patch).toHaveBeenLastCalledWith({ source: "tasks" });

    cleanup();
    renderToolbar(patch, { source: "tasks" });
    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    const reconfigure = await screen.findAllByRole("button", { name: /Configure/i });
    fireEvent.click(reconfigure[0]);

    fireEvent.click(await screen.findByRole("radio", { name: "Files" }));
    expect(patch).toHaveBeenLastCalledWith({ source: null });
  });

  it("applies grouping when a property is clicked in Group popover", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "Group" }));
    fireEvent.click(await screen.findByText("File name"));

    expect(patch).toHaveBeenCalledWith({
      group_by: { property: "file.name", direction: "asc" },
    });
  });

  it("adds a filter rule, toggles expression mode, and applies", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(await screen.findByText("Add filter"));
    expect(patch).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Toggle expression mode for filter 1" }));
    const exprInput = screen.getByLabelText("Filter expression 1");
    expect(exprInput).toBeInTheDocument();
  });

  it("toggles properties, adds a formula, and hides all in Properties popover", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch);

    fireEvent.click(screen.getByRole("button", { name: "Properties" }));
    fireEvent.click(await screen.findByText("Status"));
    expect(patch).toHaveBeenCalledWith({ order: ["file.name", "status"] });

    fireEvent.click(screen.getByText("Hide all"));
    expect(patch).toHaveBeenCalledWith({ order: [] });

    fireEvent.click(screen.getByText("Add formula"));
    fireEvent.change(screen.getByLabelText("Formula name"), { target: { value: "score" } });
    fireEvent.change(screen.getByLabelText("Formula expression"), { target: { value: "1 + 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save formula" }));
    expect(patch).toHaveBeenCalledWith({
      formulas: { score: "1 + 2" },
      order: ["file.name", "formula.score"],
    });
  });

  it("lists in-view properties only once in the Properties popover", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, {
      columns: [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "Properties" }));
    // In view owns Status; All properties must not repeat it.
    expect(await screen.findAllByText("Status")).toHaveLength(1);
    expect(await screen.findAllByText("File name")).toHaveLength(1);
  });

  it("does not wipe a display name when the config field blurs unchanged", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, {
      columns: [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "State", kind: "text", editable: true },
      ],
      properties: [
        { id: "file.name", label: "File name", kind: "text", group: "file", icon: "file-text", editable: false, identity: true, origin: "builtin" },
        { id: "status", label: "State", kind: "text", group: "frontmatter", icon: "type", editable: true, identity: false, origin: "frontmatter" },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "Properties" }));
    fireEvent.click(await screen.findByRole("button", { name: "Configure State" }));
    const input = await screen.findByLabelText("Display name");
    expect(input).toHaveValue("State");
    // Blur (via a Summary click) with no edit: no displayName write at all.
    fireEvent.click(screen.getByText("Sum"));
    fireEvent.blur(input);
    expect(patch).not.toHaveBeenCalledWith(expect.objectContaining({ properties: expect.anything() }));
    expect(patch).toHaveBeenCalledWith({ summaries: { status: "Sum" } });

    // Clearing the field is the intentional removal: writes null once.
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(patch).toHaveBeenCalledWith({
      properties: { status: { displayName: null } },
    });
    // And a second unchanged blur does not rewrite it.
    patch.mockClear();
    fireEvent.blur(input);
    expect(patch).not.toHaveBeenCalledWith(expect.objectContaining({ properties: expect.anything() }));
  });

  it("appends a newly chosen sort property after existing sorts and toggles existing direction", async () => {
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

    fireEvent.click(screen.getByRole("button", { name: /^Sort/ }));
    fireEvent.click(await screen.findByText(/^Status/));

    expect(patch).toHaveBeenCalledWith({
      sort: [
        { property: "file.name", direction: "asc" },
        { property: "status", direction: "asc" },
      ],
    });
  });

  it("reveals full-width Find… bar below toolbar and clears on Escape", async () => {
    const onSearch = vi.fn();
    render(
      <BasesToolbar
        path="notes/tasks.base"
        result={fixture()}
        search=""
        onSearch={onSearch}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Search this view" }));
    const input = screen.getByLabelText("Search base");
    fireEvent.change(input, { target: { value: "alpha" } });
    expect(onSearch).toHaveBeenCalledWith("alpha");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onSearch).toHaveBeenCalledWith("");
  });
});

describe("BasesToolbar folder:// integration", () => {
  const openNote = vi.fn();
  const revealFolder = vi.fn();

  beforeEach(() => {
    openNote.mockReset();
    revealFolder.mockReset();
    installViewServices({
      openNote,
      revealFolder,
      openSearch: vi.fn(),
      listFolders: () => ["projects", "projects/basalt", "notes"],
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("places Back, Forward, and FolderBreadcrumbs inside data-folder-toolbar", () => {
    const { container } = render(
      <BasesToolbar
        path="folder://projects/sub"
        result={fixture({ view_type: "cards" })}
        search=""
        onSearch={vi.fn()}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        canGoBack
        canGoForward={false}
      />,
    );

    const strip = container.querySelector('[data-folder-toolbar="true"]');
    expect(strip).not.toBeNull();
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Forward" })).toBeDisabled();
    expect(screen.getByRole("navigation", { name: "Folder breadcrumbs" })).toBeInTheDocument();
  });

  it("creates a new note or subfolder from the New menu", async () => {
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
    fireEvent.change(screen.getByLabelText("Folder name"), { target: { value: "notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreateFolder).toHaveBeenCalledWith("notes");
  });

  it("exposes Refresh, Export CSV, Open source, and Reveal in file explorer in overflow menu", async () => {
    const onRefresh = vi.fn();
    render(
      <BasesToolbar
        path="folder://projects/sub"
        result={fixture({ view_type: "cards", backing_base_path: "projects/sub/sub.base" })}
        search=""
        onSearch={vi.fn()}
        onView={vi.fn()}
        onNotice={vi.fn()}
        patch={vi.fn(async () => {})}
        newItem={vi.fn(async () => ({ matched: true, partial: false }))}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByText("Reveal in file explorer"));
    expect(revealFolder).toHaveBeenCalledWith("projects/sub");

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByText("Open source"));
    expect(openNote).toHaveBeenCalledWith("projects/sub/sub.base", { mode: "current" });
  });

  it("shows folder auto-suggestions in Filter value input and commits on click", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, {
      columns: [{ id: "file.folder", name: "folder", kind: "text", editable: false }],
      properties: [
        { id: "file.folder", label: "Folder", kind: "text", group: "file", icon: "folder", editable: false, identity: false, origin: "builtin" },
        { id: "file.name", label: "File name", kind: "text", group: "file", icon: "file-text", editable: false, identity: true, origin: "builtin" },
      ],
      identity_property: "file.name",
    });

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add filter" }));
    const valueInput = await screen.findByRole("combobox", { name: "Filter value" });
    fireEvent.click(valueInput);

    const suggestion = await screen.findByRole("option", { name: "projects/basalt" });
    fireEvent.click(suggestion);

    expect(patch).toHaveBeenCalledWith({
      filters: { and: ['file.folder == "projects/basalt"'] },
    });
  });

  it("renders Row height icon buttons in Configure view for Table layout", async () => {
    const patch = vi.fn(async () => {});
    renderToolbar(patch, { view_type: "table" });

    fireEvent.click(screen.getByRole("button", { name: "View switcher" }));
    const drillButtons = await screen.findAllByRole("button", { name: /Configure/i });
    fireEvent.click(drillButtons[0]);

    for (const label of ["Short", "Medium", "Tall", "Extra tall"]) {
      expect(await screen.findByRole("radio", { name: label })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("radio", { name: "Tall" }));
    expect(patch).toHaveBeenCalledWith({
      view: "Default view",
      view_data: { rowHeight: "tall" },
    });
  });
});
