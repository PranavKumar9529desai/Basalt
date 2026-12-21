import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { deriveValueOptions } from "../lib/valueOptions";
import type { BaseResult, BaseRow } from "../types";
import { BaseTableGrid } from "./BaseTableGrid";
import { TableBody } from "./TableBody";

afterEach(() => {
  cleanup();
});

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

describe("TableBody column alignment and interactions", () => {
  it("gives the header and a data row identical grid geometry", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "created_at", name: "created_at", kind: "date", editable: true },
    ];
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const { container } = render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row: { path: "a.md", cells: {}, group: null } }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="minmax(180px, 1fr) minmax(120px, 1fr)"
        onRowClick={() => {}}
      />,
    );

    const header = container.querySelector('[class*="sticky"]') as HTMLElement;
    const row = screen.getByRole("row") as HTMLElement;
    expect(header.style.gridTemplateColumns).toBe(row.style.gridTemplateColumns);
    expect(header.style.columnGap).toBe(row.style.columnGap);
    expect(row.style.padding).toBe("0px");
  });

  it("portals the column drag ghost to the body and locks vertical position to the header row", async () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const virtualizer = {
      getVirtualItems: () => [],
      getTotalSize: () => 0,
    };
    const { container } = render(
      <TableBody
        items={[]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
      />,
    );

    const nameHeader = container.querySelector('[data-reflow-key="file.name"]') as HTMLElement;
    const statusHeader = container.querySelector('[data-reflow-key="status"]') as HTMLElement;
    nameHeader.getBoundingClientRect = () =>
      ({ width: 180, height: 28, left: 0, top: 0, right: 180, bottom: 28, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    statusHeader.getBoundingClientRect = () =>
      ({ width: 140, height: 28, left: 180, top: 0, right: 320, bottom: 28, x: 180, y: 0, toJSON: () => ({}) }) as DOMRect;

    fireEvent.pointerDown(statusHeader, { button: 0, clientX: 200, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 250, clientY: 70 });

    await waitFor(() => {
      const ghost = document.body.querySelector('[data-column-drag-ghost="status"]') as HTMLElement | null;
      expect(ghost).not.toBeNull();
      expect(container.contains(ghost)).toBe(false);
      expect(ghost?.style.transform).toContain("translate3d(230px, 0px, 0)");
    });
  });

  it("paints every column and row boundary from the shared sash, never layout-border opacity", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const { container } = render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row: { path: "a.md", cells: {}, group: null } }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
      />,
    );

    // Header cells (2) + body cells (2) carry the static sash end border;
    // the header bar and the row carry the sash bottom border.
    expect(container.querySelectorAll(".sat-sash-border-end")).toHaveLength(4);
    expect(container.querySelectorAll(".sat-sash-border-bottom")).toHaveLength(2);
    expect(container.querySelectorAll('[class*="sat-layout-border"]')).toHaveLength(0);
  });

  it("resizes a column in 10px keyboard steps through the sash separator", () => {
    const onResizeColumn = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const { container } = render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row: { path: "a.md", cells: {}, group: null } }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="200px 140px"
        onRowClick={() => {}}
        onResizeColumn={onResizeColumn}
      />,
    );

    const headerCell = container.querySelector('[data-reflow-key="file.name"]') as HTMLElement;
    headerCell.getBoundingClientRect = () =>
      ({ width: 200, height: 28, left: 0, top: 0, right: 200, bottom: 28, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const sash = screen.getByRole("separator", { name: "Resize File name" });
    sash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(onResizeColumn).toHaveBeenCalledWith("file.name", 210);
    sash.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }),
    );
    expect(onResizeColumn).toHaveBeenCalledWith("file.name", 150);
  });

  it("opens note on clickable file.name link and sorts on column header click", () => {
    const onOpenPath = vi.fn();
    const onSortColumn = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const row: BaseRow = {
      path: "notes/alpha.md",
      cells: {
        "file.name": { type: "text", value: "alpha" },
        status: { type: "text", value: "open" },
      },
      group: null,
    };
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onOpenPath={onOpenPath}
        onSortColumn={onSortColumn}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "alpha" }));
    expect(onOpenPath).toHaveBeenCalledWith("notes/alpha.md", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Sort by Status" }));
    expect(onSortColumn).toHaveBeenCalledWith("status", [
      { property: "status", direction: "asc" },
    ]);
  });

  it("toggles checkbox cells and commits inline text edits via the editor", async () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "done", name: "Done", kind: "bool", editable: true },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const row: BaseRow = {
      path: "notes/task.md",
      cells: {
        "file.name": { type: "text", value: "task" },
        done: { type: "checkbox", value: false },
        status: { type: "text", value: "todo" },
      },
      group: null,
    };
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const editor = mockEditor([row]);
    const apply = editor.apply;

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 100px 140px"
        onRowClick={() => {}}
        editor={editor}
        editingCell={{ rowIndex: 0, colIndex: 2 }}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Done" }));
    expect(apply).toHaveBeenCalledWith({ propertyId: "done", rowKeys: ["notes/task.md"], edit: {
      kind: "set",
      value: { type: "checkbox", value: true },
    } });

    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "in-progress" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/task.md"], edit: {
        kind: "set",
        value: { type: "text", value: "in-progress" },
      } });
    });
  });

  it("supports range selection and Backspace clear in BaseTableGrid", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });

    try {
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const rows: BaseRow[] = [
        {
          path: "notes/a.md",
          cells: {
            "file.name": { type: "text", value: "a" },
            status: { type: "text", value: "draft" },
          },
          group: null,
        },
        {
          path: "notes/b.md",
          cells: {
            "file.name": { type: "text", value: "b" },
            status: { type: "text", value: "review" },
          },
          group: null,
        },
      ];

      const editor = mockEditor(rows);

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          editor={editor}
          onRefresh={async () => {}}
        />,
      );

      const grid = screen.getByRole("grid", { name: "Base results" });
      const firstStatus = screen.getByText("draft").closest("[data-cell='status']")!;
      const secondStatus = screen.getByText("review").closest("[data-cell='status']")!;

      fireEvent.click(firstStatus);
      fireEvent.click(secondStatus, { shiftKey: true });

      expect(firstStatus).toHaveAttribute("data-selected", "true");
      expect(secondStatus).toHaveAttribute("data-selected", "true");

      fireEvent.keyDown(grid, { key: "Backspace" });
      await waitFor(() => {
        expect(editor.mutate).toHaveBeenCalledWith([
          { path: "notes/a.md", rowId: "notes/a.md", property: "status", op: { op: "clear" } },
          { path: "notes/b.md", rowId: "notes/b.md", property: "status", op: { op: "clear" } },
        ]);
      });
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
      }
    }
  });

  it("clears the sparse row past an unloaded gap, not the dense row at that index", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });

    try {
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const rowA: BaseRow = {
        path: "notes/a.md",
        cells: {
          "file.name": { type: "text", value: "a" },
          status: { type: "text", value: "draft-a" },
        },
        group: null,
      };
      const rowC: BaseRow = {
        path: "notes/c.md",
        cells: {
          "file.name": { type: "text", value: "c" },
          status: { type: "text", value: "draft-c" },
        },
        group: null,
      };
      const editor = mockEditor([rowA, rowC]);

      render(
        <BaseTableGrid
          rows={[rowA, rowC]}
          sparseRows={[rowA, undefined, rowC]}
          totalCount={3}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          editor={editor}
          onRefresh={async () => {}}
        />,
      );

      const grid = screen.getByRole("grid", { name: "Base results" });
      const sparseStatus = screen.getByText("draft-c").closest("[data-cell='status']")!;
      fireEvent.click(sparseStatus);
      fireEvent.keyDown(grid, { key: "Backspace" });
      await waitFor(() => {
        expect(editor.mutate).toHaveBeenCalledWith([
          { path: "notes/c.md", rowId: "notes/c.md", property: "status", op: { op: "clear" } },
        ]);
      });
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
      }
    }
  });

  it("drops a row on a group header by typed value, not group identity", () => {
    const onDropToGroup = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const row: BaseRow = {
      path: "notes/a.md",
      cells: {
        "file.name": { type: "text", value: "a" },
        status: { type: "text", value: "todo" },
      },
      group: "string:todo",
    };
    const items = [
      {
        kind: "header" as const,
        key: "group-string:done",
        group: {
          id: "string:done",
          label: "done",
          count: 1,
          key: { type: "text" as const, value: "done" },
        },
      },
      { kind: "row" as const, key: "row-0", row },
      {
        kind: "header" as const,
        key: "group-null:",
        group: {
          id: "null:",
          label: "",
          count: 0,
          key: { type: "null" as const },
        },
      },
    ];
    const virtualizer = {
      getVirtualItems: () =>
        items.map((_, index) => ({ index, size: 28, start: index * 28, key: index })),
      getTotalSize: () => 84,
    };

    const { container } = render(
      <TableBody
        items={items}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onDropToGroup={onDropToGroup}
      />,
    );

    const store = new Map<string, string>();
    const dataTransfer = {
      setData: (kind: string, value: string) => {
        store.set(kind, value);
      },
      getData: (kind: string) => store.get(kind) ?? "",
      effectAllowed: "",
    };
    fireEvent.dragStart(screen.getByRole("row"), { dataTransfer });

    const doneHeader = container.querySelector('[data-base-group="string:done"]')!;
    fireEvent.drop(doneHeader, { dataTransfer });
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", { type: "text", value: "done" });
    expect(onDropToGroup).not.toHaveBeenCalledWith("notes/a.md", "string:done");

    const emptyHeader = container.querySelector('[data-base-group="null:"]')!;
    fireEvent.drop(emptyHeader, { dataTransfer });
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", { type: "null" });
  });

  it("opens a closed canonical picker for task-row status instead of a text input", async () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const row: BaseRow = {
      path: "notes/t.md",
      row_id: "notes/t.md#1",
      line_description: "One",
      cells: {
        "file.name": { type: "text", value: "t" },
        status: { type: "text", value: "todo" },
      },
      group: null,
    };
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const editor = mockEditor([row]);
    const apply = editor.apply;

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        editor={editor}
        editingCell={{ rowIndex: 0, colIndex: 1 }}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Edit Status" })).toBeNull();
    const trigger = screen.getByRole("combobox", { name: "Edit Status" });
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const done = await screen.findByRole("option", { name: "done" });
    fireEvent.mouseMove(done);
    fireEvent.pointerDown(done);
    fireEvent.pointerUp(done);
    fireEvent.click(done);

    await waitFor(() => {
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/t.md#1"], edit: {
        kind: "set",
        value: { type: "text", value: "done" },
      } });
    });
  });

  it("keeps free-text entry with suggestion options for file-row status", async () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const rows: BaseRow[] = [
      {
        path: "notes/a.md",
        cells: {
          "file.name": { type: "text", value: "a" },
          status: { type: "text", value: "blocked" },
        },
        group: null,
      },
      {
        path: "notes/b.md",
        cells: {
          "file.name": { type: "text", value: "b" },
          status: { type: "text", value: "doing" },
        },
        group: null,
      },
    ];
    const virtualizer = {
      getVirtualItems: () =>
        rows.map((_, index) => ({ index, size: 28, start: index * 28, key: index })),
      getTotalSize: () => 56,
    };

    const editor = mockEditor(rows);

    render(
      <TableBody
        items={rows.map((row, index) => ({
          kind: "row" as const,
          key: `row-${index}`,
          row,
        }))}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        editor={editor}
        editingCell={{ rowIndex: 0, colIndex: 1 }}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
    expect(input.value).toBe("blocked");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() => {
      const options = screen
        .queryAllByRole("option", { hidden: true })
        .map((option) => (option.textContent ?? "").trim());
      expect(options).toContain("blocked");
      expect(options).toContain("todo");
      expect(options).toContain("doing");
    });
  });

  it("offers no editor for task-internal columns", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "section", name: "Section", kind: "text", editable: false },
    ];
    const row: BaseRow = {
      path: "notes/t.md",
      row_id: "notes/t.md#1",
      line_description: "One",
      cells: {
        "file.name": { type: "text", value: "t" },
        section: { type: "text", value: "Inbox" },
      },
      group: null,
    };
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const editor = mockEditor([row]);

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        editor={editor}
        editingCell={{ rowIndex: 0, colIndex: 1 }}
      />,
    );

    expect(screen.queryByLabelText("Edit Section")).toBeNull();
    expect(screen.getByText("Inbox")).toBeInTheDocument();
  });

  it("commits and moves down/up on Tab/Shift-Tab inside the table editor", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });

    try {
        const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const rows: BaseRow[] = [
        {
          path: "notes/a.md",
          cells: {
            "file.name": { type: "text", value: "a" },
            status: { type: "text", value: "draft" },
          },
          group: null,
        },
        {
          path: "notes/b.md",
          cells: {
            "file.name": { type: "text", value: "b" },
            status: { type: "text", value: "review" },
          },
          group: null,
        },
      ];

      const editor = mockEditor(rows);
      const apply = editor.apply;

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          editor={editor}
          onRefresh={async () => {}}
        />,
      );

      const firstStatus = screen.getByText("draft").closest("[data-cell='status']")!;
      fireEvent.click(firstStatus);
      fireEvent.keyDown(firstStatus, { key: "F2" });

      const firstInput = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
      fireEvent.change(firstInput, { target: { value: "shipped" } });
      fireEvent.keyDown(firstInput, { key: "Tab" });

      await waitFor(() => {
        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/a.md"], edit: {
          kind: "set",
          value: { type: "text", value: "shipped" },
        } });
      });

      const secondInput = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
      expect(secondInput).not.toBe(firstInput);
      expect(secondInput.value).toBe("review");

      fireEvent.blur(firstInput);
      expect(apply).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(secondInput, { key: "Tab", shiftKey: true });
      await waitFor(() => {
        const backInput = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
        expect(backInput.value).toBe("draft");
      });
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
      }
    }
  });

  it("cycles a focused task-status cell on Space without opening the picker", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });

    try {
        const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const rows: BaseRow[] = [
        {
          path: "notes/a.md",
          row_id: "notes/a.md#1",
          cells: {
            "file.name": { type: "text", value: "a" },
            status: { type: "text", value: "todo" },
          },
          group: null,
        },
        {
          path: "notes/b.md",
          cells: {
            "file.name": { type: "text", value: "b" },
            status: { type: "text", value: "blocked" },
          },
          group: null,
        },
      ];

      const editor = mockEditor(rows);
      const apply = editor.apply;

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          editor={editor}
          onRefresh={async () => {}}
        />,
      );

      const grid = screen.getByRole("grid", { name: "Base results" });
      const taskStatus = screen.getByText("todo").closest("[data-cell='status']")!;
      fireEvent.click(taskStatus);
      fireEvent.keyDown(grid, { key: " " });

      await waitFor(() => {
        expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/a.md#1"], edit: {
          kind: "set",
          value: { type: "text", value: "in_progress" },
        } });
      });
      expect(screen.queryByRole("option", { name: "done" })).toBeNull();

      const fileStatus = screen.getByText("blocked").closest("[data-cell='status']")!;
      fireEvent.click(fileStatus);
      fireEvent.keyDown(grid, { key: " " });
      expect(apply).toHaveBeenCalledTimes(1);
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
      }
    }
  });

  it("prefetches the full selection so clear covers a previously unloaded row", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetHeight",
    );
    const origOffsetWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetWidth",
    );
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 800,
    });

    try {
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const makeStatusRow = (path: string, value: string): BaseRow => ({
        path,
        cells: {
          "file.name": { type: "text", value: path },
          status: { type: "text", value },
        },
        group: null,
      });
      const rowA = makeStatusRow("notes/a.md", "draft-a");
      const rowM = makeStatusRow("notes/m.md", "draft-m");
      const rowC = makeStatusRow("notes/c.md", "draft-c");
      const editor = mockEditor([rowA, rowC]);
      const ensureRange = vi.fn(async () => ({
        complete: true,
        missingRanges: [] as Array<[number, number]>,
        sparseRows: [rowA, rowM, rowC] as Array<BaseRow | undefined>,
        totalCount: 3,
      }));

      render(
        <BaseTableGrid
          rows={[rowA, rowC]}
          sparseRows={[rowA, undefined, rowC]}
          totalCount={3}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          editor={editor}
          onRefresh={async () => {}}
          ensureRange={ensureRange}
        />,
      );

      const grid = screen.getByRole("grid", { name: "Base results" });
      const firstStatus = screen
        .getByText("draft-a")
        .closest("[data-cell='status']")!;
      const lastStatus = screen
        .getByText("draft-c")
        .closest("[data-cell='status']")!;
      // The middle row renders as a placeholder until its page loads.
      expect(
        document.querySelector("[data-table-row-placeholder='1']"),
      ).not.toBeNull();
      fireEvent.click(firstStatus);
      fireEvent.click(lastStatus, { shiftKey: true });
      fireEvent.keyDown(grid, { key: "Backspace" });

      await waitFor(() => {
        expect(editor.mutate).toHaveBeenCalledWith([
          {
            path: "notes/a.md",
            rowId: "notes/a.md",
            property: "status",
            op: { op: "clear" },
          },
          {
            path: "notes/m.md",
            rowId: "notes/m.md",
            property: "status",
            op: { op: "clear" },
          },
          {
            path: "notes/c.md",
            rowId: "notes/c.md",
            property: "status",
            op: { op: "clear" },
          },
        ]);
      });
      expect(ensureRange).toHaveBeenCalledWith(0, 2);
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "offsetHeight",
          origOffsetHeight,
        );
      }
      if (origOffsetWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "offsetWidth",
          origOffsetWidth,
        );
      }
    }
  });

  it("keeps the draft and its row identity when a refresh reorders rows mid-edit", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetHeight",
    );
    const origOffsetWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetWidth",
    );
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      value: 800,
    });

    try {
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ];
      const rowA: BaseRow = {
        path: "notes/a.md",
        cells: {
          "file.name": { type: "text", value: "a" },
          status: { type: "text", value: "draft" },
        },
        group: null,
      };
      const rowB: BaseRow = {
        path: "notes/b.md",
        cells: {
          "file.name": { type: "text", value: "b" },
          status: { type: "text", value: "review" },
        },
        group: null,
      };
      const editor = mockEditor([rowA, rowB]);
      const gridProps = {
        columns,
        groups: [] as BaseResult["groups"],
        gridTemplateColumns: "180px 140px",
        onRowClick: () => {},
        editor,
        onRefresh: async () => {},
      };

      const { rerender } = render(
        <BaseTableGrid {...gridProps} rows={[rowA, rowB]} />,
      );

      const firstStatus = screen
        .getByText("draft")
        .closest("[data-cell='status']")!;
      fireEvent.click(firstStatus);
      fireEvent.keyDown(firstStatus, { key: "F2" });
      const input = screen.getByRole("combobox", {
        name: "Edit Status",
      }) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "draftX" } });

      // Refresh swap: B first, A second, with A's stored value changed
      // externally. The editor belongs to A's rowKey, so the draft stays.
      const rowARefreshed: BaseRow = {
        ...rowA,
        cells: { ...rowA.cells, status: { type: "text", value: "external-A" } },
      };
      rerender(<BaseTableGrid {...gridProps} rows={[rowB, rowARefreshed]} />);

      const inputAfter = screen.getByRole("combobox", {
        name: "Edit Status",
      }) as HTMLInputElement;
      expect(inputAfter.value).toBe("draftX");

      fireEvent.keyDown(inputAfter, { key: "Enter" });
      await waitFor(() => {
        expect(editor.apply).toHaveBeenCalledWith({
          propertyId: "status",
          rowKeys: ["notes/a.md"],
          edit: { kind: "set", value: { type: "text", value: "draftX" } },
        });
      });
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "offsetHeight",
          origOffsetHeight,
        );
      }
      if (origOffsetWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "offsetWidth",
          origOffsetWidth,
        );
      }
    }
  });
});
