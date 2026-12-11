import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { deriveValueOptions } from "../lib/valueOptions";
import type { BaseResult, BaseRow } from "../types";
import { ListBody } from "./ListBody";
import { sortBaseRows } from "./ListBody.helpers";

function mockEditor(rows: BaseRow[]) {
  const apply = vi.fn().mockResolvedValue({ applied: [], rejected: [] });
  const mutate = vi.fn().mockResolvedValue(null);
  return {
    apply,
    mutate,
    options: (request: Omit<Parameters<typeof deriveValueOptions>[0], "rows">) =>
      deriveValueOptions({ ...request, rows }),
  };
}

const SAMPLE_ROWS: BaseRow[] = [
  {
    path: "projects/sub",
    cells: {
      "file.name": { type: "text", value: "sub" },
      "file.mtime": { type: "datetime", value: "2026-12-02T10:15:00" },
      "file.ctime": { type: "datetime", value: "2026-12-01T09:00:00" },
      status: { type: "text", value: "active" },
    },
    group: null,
    is_folder: true,
  },
  {
    path: "projects/alpha.md",
    cells: {
      "file.name": { type: "text", value: "alpha" },
      "file.mtime": { type: "datetime", value: "2026-12-03T14:30:00" },
      "file.ctime": { type: "datetime", value: "2026-11-28T08:00:00" },
      status: { type: "text", value: "done" },
    },
    group: null,
  },
];

function makeListRow(path: string, name: string, isFolder = false): BaseRow {
  return {
    path,
    cells: {
      "file.name": { type: "text", value: name },
      "file.mtime": { type: "datetime", value: "2026-12-02T10:15:00" },
      "file.ctime": { type: "datetime", value: "2026-12-01T09:00:00" },
    },
    group: null,
    ...(isFolder ? { is_folder: true } : {}),
  };
}

function mockRowRect(el: HTMLElement, top: number) {
  const rect = {
    x: 0,
    y: top,
    left: 0,
    top,
    width: 800,
    height: 32,
    right: 800,
    bottom: top + 32,
    toJSON: () => ({}),
  } as DOMRect;
  const slot = el.querySelector<HTMLElement>("[data-grid-card-key]");
  if (slot) slot.getBoundingClientRect = () => rect;
  el.getBoundingClientRect = () => rect;
}

describe("ListBody", () => {
  const openNote = vi.fn();
  const revealFolder = vi.fn();

  const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");

  beforeEach(() => {
    openNote.mockReset();
    revealFolder.mockReset();
    installViewServices({ openNote, revealFolder } as unknown as ViewServices);
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (origOffsetHeight) {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
    }
    if (origOffsetWidth) {
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
    }
    cleanup();
  });

  it("renders default Title (3x flex), Date modified, and Date created columns plus custom properties", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];

    render(<ListBody rows={SAMPLE_ROWS} columns={columns} />);

    const titleHeader = screen.getByRole("button", { name: /Sort by Title/i });
    const modifiedHeader = screen.getByRole("button", { name: /Sort by Date modified/i });
    const createdHeader = screen.getByRole("button", { name: /Sort by Date created/i });
    const statusHeader = screen.getByRole("button", { name: /Sort by Status/i });

    expect(titleHeader).toBeInTheDocument();
    expect(modifiedHeader).toBeInTheDocument();
    expect(createdHeader).toBeInTheDocument();
    expect(statusHeader).toBeInTheDocument();

    const headerGrid = titleHeader.parentElement as HTMLElement;
    expect(headerGrid.style.gridTemplateColumns).toContain("3fr");

    expect(screen.getByText("sub")).toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
    expect(screen.getByText("done")).toBeInTheDocument();
    expect(screen.getByText("2026-12-03 14:30")).toBeInTheDocument();
    expect(screen.getByText("2026-11-28 08:00")).toBeInTheDocument();
  });

  it("distinguishes folder rows from note rows with icons and opens on click", () => {
    render(
      <ListBody
        rows={SAMPLE_ROWS}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
      />,
    );

    const folderRow = screen.getByText("sub").closest("[data-row-path]");
    const noteRow = screen.getByText("alpha").closest("[data-row-path]");
    expect(folderRow).toHaveAttribute("data-row-kind", "folder");
    expect(noteRow).toHaveAttribute("data-row-kind", "note");

    fireEvent.click(screen.getByText("alpha"));
    expect(openNote).toHaveBeenCalledWith("projects/alpha.md", { mode: "current" });

    fireEvent.click(screen.getByText("sub"), { ctrlKey: true });
    expect(openNote).toHaveBeenCalledWith("folder://projects/sub", { mode: "tab" });
  });

  it("toggles column sort direction and shows directional chevron when header is clicked", () => {
    const onSortColumn = vi.fn();
    const { rerender } = render(
      <ListBody
        rows={SAMPLE_ROWS}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        sort={[{ property: "file.name", direction: "asc" }]}
        onSortColumn={onSortColumn}
      />,
    );

    const titleHeader = screen.getByRole("button", { name: /Sort by Title/i });
    expect(titleHeader).toHaveAttribute("data-sort-direction", "asc");

    fireEvent.click(titleHeader);
    expect(onSortColumn).toHaveBeenCalledWith("file.name", [
      { property: "file.name", direction: "desc" },
    ]);

    rerender(
      <ListBody
        rows={SAMPLE_ROWS}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        sort={[{ property: "file.mtime", direction: "desc" }]}
        onSortColumn={onSortColumn}
      />,
    );

    expect(screen.getByRole("button", { name: /Sort by Title/i })).not.toHaveAttribute(
      "data-sort-direction",
    );
    expect(screen.getByRole("button", { name: /Sort by Date modified/i })).toHaveAttribute(
      "data-sort-direction",
      "desc",
    );
  });

  it("opens a row action menu from the ... button without triggering row open", async () => {
    render(
      <ListBody
        rows={SAMPLE_ROWS}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
      />,
    );

    const menuButton = screen.getByRole("button", { name: "Actions for alpha" });
    fireEvent.click(menuButton);

    expect(openNote).not.toHaveBeenCalled();

    const openInNewTab = await screen.findByText("Open in new tab");
    fireEvent.click(openInNewTab);
    expect(openNote).toHaveBeenCalledWith("projects/alpha.md", { mode: "tab" });
  });

  it("invokes onDeleteRow from the ... row menu and renders empty state when rows are empty", async () => {
    const onDeleteRow = vi.fn();
    const { rerender } = render(
      <ListBody
        rows={SAMPLE_ROWS}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        onDeleteRow={onDeleteRow}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Actions for alpha" }));
    fireEvent.click(await screen.findByText("Delete"));
    expect(onDeleteRow).toHaveBeenCalledWith(SAMPLE_ROWS[1]);

    rerender(
      <ListBody
        rows={[]}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
      />,
    );
    expect(screen.getByText("No results.")).toBeInTheDocument();
  });

  it("sorts rows with natural Title order, Date modified, and Folders first toggle", () => {
    const rows: BaseRow[] = [
      {
        path: "notes/Note 10.md",
        cells: {
          "file.name": { type: "text", value: "Note 10" },
          "file.mtime": { type: "datetime", value: "2026-12-01T10:00:00" },
        },
        group: null,
      },
      {
        path: "notes/Note 2.md",
        cells: {
          "file.name": { type: "text", value: "Note 2" },
          "file.mtime": { type: "datetime", value: "2026-12-03T10:00:00" },
        },
        group: null,
      },
      {
        path: "notes/Zebra",
        cells: {
          "file.name": { type: "text", value: "Zebra" },
          "file.mtime": { type: "datetime", value: "2026-11-30T10:00:00" },
        },
        group: null,
        is_folder: true,
      },
    ];

    const byTitleFoldersFirst = sortBaseRows(
      rows,
      [{ property: "file.name", direction: "asc" }],
      true,
    );
    expect(byTitleFoldersFirst.map((r) => r.path)).toEqual([
      "notes/Zebra",
      "notes/Note 2.md",
      "notes/Note 10.md",
    ]);

    const byMtimeDescMixed = sortBaseRows(
      rows,
      [{ property: "file.mtime", direction: "desc" }],
      false,
    );
    expect(byMtimeDescMixed.map((r) => r.path)).toEqual([
      "notes/Note 2.md",
      "notes/Note 10.md",
      "notes/Zebra",
    ]);
  });

  it("auto-switches a non-manual sort to manual order by emitting the reordered row snapshot", () => {
    const onReorder = vi.fn();
    const rows = [
      makeListRow("notes/alpha.md", "alpha"),
      makeListRow("notes/beta.md", "beta"),
      makeListRow("notes/gamma.md", "gamma"),
    ];

    const { container } = render(
      <ListBody
        rows={rows}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        allowReorder={false}
        onReorder={onReorder}
      />,
    );

    const alpha = container.querySelector('[data-row-path="notes/alpha.md"]') as HTMLElement;
    const beta = container.querySelector('[data-row-path="notes/beta.md"]') as HTMLElement;
    const gamma = container.querySelector('[data-row-path="notes/gamma.md"]') as HTMLElement;
    mockRowRect(alpha, 32);
    mockRowRect(beta, 64);
    mockRowRect(gamma, 96);

    fireEvent.pointerDown(alpha, { button: 0, clientX: 100, clientY: 42 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 72 });

    expect(container.querySelector('[data-drag-ghost="notes/alpha.md"]')).not.toBeNull();
    const dragged = container.querySelector(
      '[data-row-path="notes/alpha.md"]',
    ) as HTMLElement;
    expect(dragged.getAttribute("data-dragging-row")).toBe("true");
    expect(dragged.style.height).toBe("32px");

    fireEvent.pointerUp(window, { clientX: 100, clientY: 72 });

    expect(container.querySelector("[data-drag-ghost]")).toBeNull();
    expect(onReorder).toHaveBeenCalledWith([
      "notes/beta.md",
      "notes/alpha.md",
      "notes/gamma.md",
    ]);
  });

  it("drops a note row into a folder row centre but reorders past its outer edge", () => {
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();
    const rows = [
      makeListRow("projects", "projects", true),
      makeListRow("notes/alpha.md", "alpha"),
      makeListRow("notes/beta.md", "beta"),
    ];

    const { container } = render(
      <ListBody
        rows={rows}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        allowReorder
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const folder = container.querySelector('[data-row-path="projects"]') as HTMLElement;
    const alpha = container.querySelector('[data-row-path="notes/alpha.md"]') as HTMLElement;
    const beta = container.querySelector('[data-row-path="notes/beta.md"]') as HTMLElement;
    mockRowRect(folder, 32);
    mockRowRect(alpha, 64);
    mockRowRect(beta, 96);

    // Centre of the 32px folder row (y=48) is inside the inner 60% zone.
    fireEvent.pointerDown(beta, { button: 0, clientX: 100, clientY: 106 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 48 });
    expect(folder.getAttribute("data-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 100, clientY: 48 });
    expect(onMoveToFolder).toHaveBeenCalledWith("notes/beta.md", "projects");
    expect(onReorder).not.toHaveBeenCalled();

    // y=34 is in the folder row's top outer band, so beta reorders past projects.
    fireEvent.pointerDown(beta, { button: 0, clientX: 100, clientY: 106 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 34 });
    expect(
      container.querySelector('[data-row-path="projects"]')?.getAttribute("data-drop-target"),
    ).toBeNull();
    fireEvent.pointerUp(window, { clientX: 100, clientY: 34 });

    expect(onMoveToFolder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "notes/beta.md",
      "projects",
      "notes/alpha.md",
    ]);
  });

  it("nests subfolder rows while blocking descendant cycles", () => {
    const onReorder = vi.fn();
    const onMoveToFolder = vi.fn();
    const rows = [
      makeListRow("projects", "projects", true),
      makeListRow("projects/sub", "sub", true),
      makeListRow("archive", "archive", true),
    ];

    const { container } = render(
      <ListBody
        rows={rows}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        allowReorder
        onReorder={onReorder}
        onMoveToFolder={onMoveToFolder}
      />,
    );

    const projects = container.querySelector('[data-row-path="projects"]') as HTMLElement;
    const subfolder = container.querySelector('[data-row-path="projects/sub"]') as HTMLElement;
    const archive = container.querySelector('[data-row-path="archive"]') as HTMLElement;
    mockRowRect(projects, 32);
    mockRowRect(subfolder, 64);
    mockRowRect(archive, 96);

    fireEvent.pointerDown(subfolder, { button: 0, clientX: 100, clientY: 74 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 112 });
    expect(archive.getAttribute("data-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 100, clientY: 112 });
    expect(onMoveToFolder).toHaveBeenCalledWith("projects/sub", "archive");

    fireEvent.pointerDown(projects, { button: 0, clientX: 100, clientY: 42 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 80 });
    expect(subfolder.getAttribute("data-drop-target")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 100, clientY: 80 });

    expect(onMoveToFolder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith([
      "projects/sub",
      "projects",
      "archive",
    ]);
  });

  it("threads onOpenPath into row menu Open and exposes Duplicate for non-markdown files", async () => {
    const onOpenPath = vi.fn();
    const onDuplicateRow = vi.fn();
    const rows = [
      makeListRow("projects/sub", "sub", true),
      makeListRow("assets/photo.png", "photo"),
    ];

    render(
      <ListBody
        rows={rows}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        onOpenPath={onOpenPath}
        onDuplicateRow={onDuplicateRow}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Actions for photo" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    expect(onDuplicateRow).toHaveBeenCalledWith(rows[1]);

    fireEvent.click(screen.getByRole("button", { name: "Actions for sub" }));
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open" }));
    expect(onOpenPath).toHaveBeenCalledWith("folder://projects/sub", "current");
    expect(openNote).not.toHaveBeenCalled();
  });

  it("exposes a listbox roving cursor that opens rows with Enter and extends with Shift+Arrow", async () => {
    const onOpenRow = vi.fn();
    const onExtendSelection = vi.fn();
    const rows = [
      makeListRow("notes/alpha.md", "alpha"),
      makeListRow("notes/beta.md", "beta"),
    ];

    const { container } = render(
      <ListBody
        rows={rows}
        columns={[{ id: "file.name", name: "File name", kind: "text", editable: false }]}
        onOpenRow={onOpenRow}
        onExtendSelection={onExtendSelection}
      />,
    );

    expect(screen.getByRole("listbox", { name: "Folder contents" })).not.toBeNull();
    const surface = (path: string) =>
      container.querySelector(
        `[data-row-path="${path}"] [data-card-surface="true"]`,
      ) as HTMLElement;

    const alpha = surface("notes/alpha.md");
    const beta = surface("notes/beta.md");
    expect(alpha.tabIndex).toBe(0);
    expect(beta.tabIndex).toBe(-1);

    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowDown" });

    await waitFor(() => expect(beta).toHaveFocus());
    expect(alpha.tabIndex).toBe(-1);
    expect(beta.tabIndex).toBe(0);

    fireEvent.keyDown(beta, { key: "ArrowUp", shiftKey: true });
    await waitFor(() => expect(alpha).toHaveFocus());
    expect(onExtendSelection).toHaveBeenCalledWith(
      "notes/alpha.md",
      "notes/beta.md",
    );

    fireEvent.keyDown(alpha, { key: "Enter" });
    expect(onOpenRow).toHaveBeenCalledWith(rows[0]);
  });

  it("supports inline PropertyCell editing in list rows without opening the row", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          status: { type: "text", value: "active" },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    render(
      <ListBody
        rows={rows}
        columns={columns}
        onOpenRow={onOpenRow}
        editor={editor}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    expect(onOpenRow).not.toHaveBeenCalled();

    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "archived" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/alpha.md"], edit: {
        kind: "set",
        value: { type: "text", value: "archived" },
      } });
    });
  });

  it("makes list cells click-to-editable and suggests tags excluding present items", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "file.tags", name: "Tags", kind: "list", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          "file.tags": {
            type: "list",
            items: [
              { type: "text", value: "work" },
              { type: "text", value: "urgent" },
            ],
          },
        },
        group: null,
      },
      {
        path: "notes/beta.md",
        cells: {
          "file.name": { type: "text", value: "beta" },
          "file.tags": {
            type: "list",
            items: [
              { type: "text", value: "home" },
              { type: "text", value: "work" },
            ],
          },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    render(
      <ListBody
        rows={rows}
        columns={columns}
        onOpenRow={onOpenRow}
        editor={editor}
      />,
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Edit Tags" })[0]!);
    expect(onOpenRow).not.toHaveBeenCalled();

    const input = screen.getByRole("combobox", { name: "Add to Tags" }) as HTMLInputElement;
    const listId = input.getAttribute("aria-controls");
    expect(listId).toBeTruthy();
    const listbox = document.getElementById(listId!);
    const suggestions = [...(listbox?.querySelectorAll('[role="option"]') ?? [])].map(
      (option) => option.textContent?.trim(),
    );
    expect(suggestions).toEqual(["home"]);

    fireEvent.change(input, { target: { value: "home" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "file.tags", rowKeys: ["notes/alpha.md"], edit: {
        kind: "add",
        value: { type: "text", value: "home" },
      } });
    });
  });

  it("opens a closed canonical picker for task-row status in List", async () => {
    const onOpenRow = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/alpha.md",
        row_id: "notes/alpha.md#1",
        line_description: "Alpha",
        cells: {
          "file.name": { type: "text", value: "alpha" },
          status: { type: "text", value: "todo" },
        },
        group: null,
      },
    ];

    const editor = mockEditor(rows);
    const apply = editor.apply;

    render(
      <ListBody
        rows={rows}
        columns={columns}
        onOpenRow={onOpenRow}
        editor={editor}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit Status" }));
    expect(onOpenRow).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Edit Status" })).toBeNull();

    expect(screen.getByRole("combobox", { name: "Edit Status" })).toHaveAttribute("aria-expanded", "true");
    const done = await screen.findByRole("option", { name: "done" });
    fireEvent.mouseMove(done);
    fireEvent.pointerDown(done);
    fireEvent.pointerUp(done);
    fireEvent.click(done);

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/alpha.md#1"], edit: {
        kind: "set",
        value: { type: "text", value: "done" },
      } });
    });
  });
});
