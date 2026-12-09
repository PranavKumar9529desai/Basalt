import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import { BaseTableGrid } from "./BaseTableGrid";
import { TableBody } from "./TableBody";

afterEach(() => {
  cleanup();
});

describe("TableBody column alignment and interactions", () => {
  it("gives the header and a data row identical grid geometry", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "created_at", name: "created_at", kind: "date" },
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

  it("opens note on clickable file.name link and sorts on column header click", () => {
    const onOpenPath = vi.fn();
    const onSortColumn = vi.fn();
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "status", name: "Status", kind: "text" },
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

  it("toggles checkbox cells and commits inline text edits via onMutateCell", async () => {
    const onMutateCell = vi.fn().mockResolvedValue(undefined);
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "done", name: "Done", kind: "bool" },
      { id: "status", name: "Status", kind: "text" },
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

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 100px 140px"
        onRowClick={() => {}}
        onMutateCell={onMutateCell}
        editingCell={{ rowIndex: 0, colIndex: 2 }}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Done" }));
    expect(onMutateCell).toHaveBeenCalledWith("notes/task.md", "done", {
      op: "set",
      value: { type: "checkbox", value: true },
    });

    const input = screen.getByLabelText("Edit Status") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "in-progress" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onMutateCell).toHaveBeenCalledWith("notes/task.md", "status", {
        op: "set",
        value: { type: "text", value: "in-progress" },
      });
    });
  });

  it("supports range selection and Backspace clear in BaseTableGrid", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, value: 400 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, value: 800 });

    try {
      const onBatchMutate = vi.fn().mockResolvedValue(undefined);
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text" },
        { id: "status", name: "Status", kind: "text" },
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

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          onBatchMutate={onBatchMutate}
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
        expect(onBatchMutate).toHaveBeenCalledWith([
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

  it("opens a closed canonical picker for task-row status instead of a text input", async () => {
    const onMutateCell = vi.fn().mockResolvedValue(undefined);
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "status", name: "Status", kind: "text" },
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

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onMutateCell={onMutateCell}
        editingCell={{ rowIndex: 0, colIndex: 1 }}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Edit Status" })).toBeNull();
    const trigger = screen.getByLabelText("Edit Status");
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const done = await screen.findByRole("option", { name: "done" });
    fireEvent.mouseMove(done);
    fireEvent.pointerDown(done);
    fireEvent.pointerUp(done);
    fireEvent.click(done);

    await waitFor(() => {
      expect(onMutateCell).toHaveBeenCalledWith("notes/t.md#1", "status", {
        op: "set",
        value: { type: "text", value: "done" },
      });
    });
  });

  it("keeps free-text entry with datalist options for file-row status", () => {
    const onMutateCell = vi.fn().mockResolvedValue(undefined);
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "status", name: "Status", kind: "text" },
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

    const { container } = render(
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
        onMutateCell={onMutateCell}
        editingCell={{ rowIndex: 0, colIndex: 1 }}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
    expect(input.value).toBe("blocked");
    const listId = input.getAttribute("list");
    expect(listId).toBeTruthy();
    const options = [...container.querySelectorAll(`datalist#${listId} option`)].map(
      (option) => option.getAttribute("value"),
    );
    expect(options).toContain("blocked");
    expect(options).toContain("todo");
    expect(options).toContain("doing");
  });

  it("offers no editor for task-internal columns", () => {
    const onMutateCell = vi.fn().mockResolvedValue(undefined);
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "section", name: "Section", kind: "text" },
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

    render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onMutateCell={onMutateCell}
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
      const onMutateCell = vi.fn().mockResolvedValue(undefined);
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text" },
        { id: "status", name: "Status", kind: "text" },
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

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          onMutateCell={onMutateCell}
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
        expect(onMutateCell).toHaveBeenCalledTimes(1);
        expect(onMutateCell).toHaveBeenCalledWith("notes/a.md", "status", {
          op: "set",
          value: { type: "text", value: "shipped" },
        });
      });

      const secondInput = screen.getByRole("combobox", { name: "Edit Status" }) as HTMLInputElement;
      expect(secondInput).not.toBe(firstInput);
      expect(secondInput.value).toBe("review");

      fireEvent.blur(firstInput);
      expect(onMutateCell).toHaveBeenCalledTimes(1);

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
      const onMutateCell = vi.fn().mockResolvedValue(undefined);
      const columns: BaseResult["columns"] = [
        { id: "file.name", name: "File name", kind: "text" },
        { id: "status", name: "Status", kind: "text" },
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

      render(
        <BaseTableGrid
          rows={rows}
          groups={[]}
          columns={columns}
          gridTemplateColumns="180px 140px"
          onRowClick={() => {}}
          onMutateCell={onMutateCell}
          onRefresh={async () => {}}
        />,
      );

      const grid = screen.getByRole("grid", { name: "Base results" });
      const taskStatus = screen.getByText("todo").closest("[data-cell='status']")!;
      fireEvent.click(taskStatus);
      fireEvent.keyDown(grid, { key: " " });

      await waitFor(() => {
        expect(onMutateCell).toHaveBeenCalledWith("notes/a.md#1", "status", {
          op: "set",
          value: { type: "text", value: "in_progress" },
        });
      });
      expect(screen.queryByRole("option", { name: "done" })).toBeNull();

      const fileStatus = screen.getByText("blocked").closest("[data-cell='status']")!;
      fireEvent.click(fileStatus);
      fireEvent.keyDown(grid, { key: " " });
      expect(onMutateCell).toHaveBeenCalledTimes(1);
    } finally {
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", origOffsetWidth);
      }
    }
  });
});
