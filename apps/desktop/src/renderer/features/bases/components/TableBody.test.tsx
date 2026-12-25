import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { deriveValueOptions } from "../lib/valueOptions";
import type { BaseResult, BaseRow } from "../types";
import { useEffect, useRef } from "react";
import {
  mountBaseTableGrid,
  type BaseTableGridInput,
  type NativeBaseTableGridHandle,
  type NativeTableRowHeight,
} from "./native/tableGrid";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { BaseCellValue } from "../types";
import type { PropertyEditorActions } from "../lib/propertyEditorController";
import type { BaseSort } from "./ListBody.helpers";

interface BaseTableGridProps {
  rows: BaseRow[];
  sparseRows?: readonly (BaseRow | undefined)[];
  totalCount?: number;
  groups: BaseResult["groups"];
  columns: BaseResult["columns"];
  gridTemplateColumns: string;
  rowHeight?: NativeTableRowHeight;
  sort?: BaseSort[];
  onSortColumn?: (columnId: string, nextSort: BaseSort[]) => void;
  onResizeColumn?: (columnId: string, width: number) => void;
  previewColumnIds?: string[] | null;
  onPreviewColumnOrder?: (ids: string[] | null) => void;
  onReorderColumns?: (ids: string[]) => void;
  onRowClick: (row: BaseRow, event?: ReactMouseEvent) => void;
  onOpenPath?: (path: string, event?: ReactMouseEvent) => void;
  editor?: Pick<PropertyEditorActions, "apply" | "mutate" | "options">;
  onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
  ensureRange?: BaseTableGridInput["ensureRange"];
  onNotice?: (message: string) => void;
  selectedPaths?: readonly string[];
  onToggleRowSelection?: (path: string, shiftKey: boolean) => void;
  onDropToGroup?: (rowId: string, groupValue: BaseCellValue | null) => void;
  onRefresh: () => Promise<void>;
}

function BaseTableGrid(props: BaseTableGridProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeBaseTableGridHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const toInput = (p: BaseTableGridProps): BaseTableGridInput => ({
    rows: p.rows,
    sparseRows: p.sparseRows,
    totalCount: p.totalCount,
    groups: p.groups,
    columns: p.columns,
    gridTemplateColumns: p.gridTemplateColumns,
    rowHeight: p.rowHeight,
    sort: p.sort,
    previewColumnIds: p.previewColumnIds,
    selectedPaths: p.selectedPaths,
    onSortColumn: p.onSortColumn,
    onResizeColumn: p.onResizeColumn,
    onPreviewColumnOrder: p.onPreviewColumnOrder,
    onReorderColumns: p.onReorderColumns,
    onRowClick: (row, event) =>
      p.onRowClick(row, event as unknown as ReactMouseEvent | undefined),
    onOpenPath: p.onOpenPath
      ? (path, event) =>
          p.onOpenPath?.(path, event as unknown as ReactMouseEvent | undefined)
      : undefined,
    editor: p.editor,
    onVisibleRangeChange: p.onVisibleRangeChange,
    ensureRange: p.ensureRange,
    onNotice: p.onNotice,
    onToggleRowSelection: p.onToggleRowSelection,
    onDropToGroup: p.onDropToGroup,
    onRefresh: p.onRefresh,
  });
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountBaseTableGrid(host, toInput(propsRef.current));
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);
  useEffect(() => {
    handleRef.current?.update(toInput(props));
  });
  return <div ref={hostRef} className="flex min-h-0 flex-1 flex-col" />;
}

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

function mockHeaderRects(container: HTMLElement, widths: Record<string, number>) {
  let left = 0;
  for (const [id, width] of Object.entries(widths)) {
    const header = container.querySelector<HTMLElement>(
      `[data-reflow-key="${id}"]`,
    )!;
    const origin = left;
    header.getBoundingClientRect = () =>
      ({
        width,
        height: 28,
        left: origin,
        top: 0,
        right: origin + width,
        bottom: 28,
        x: origin,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    left += width;
  }
}

describe("BaseTableGrid column alignment and interactions", () => {
  it("gives the header and a data row identical grid geometry", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "created_at", name: "created_at", kind: "date", editable: true },
    ];
    const row: BaseRow = { path: "a.md", cells: {}, group: null };
    const { container } = render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="minmax(180px, 1fr) minmax(120px, 1fr)"
        onRowClick={() => {}}
        onRefresh={async () => {}}
      />,
    );

    const header = container.querySelector('[role="rowgroup"]') as HTMLElement;
    const bodyRow = container.querySelector('[role="row"][data-table-row]') as HTMLElement;
    expect(header.style.gridTemplateColumns).toBe(bodyRow.style.gridTemplateColumns);
    expect(header.style.columnGap).toBe(bodyRow.style.columnGap);
    expect(bodyRow.style.padding).toBe("0px");
  });

  it("portals the column drag ghost to the body and locks vertical position to the header row", async () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const { container } = render(
      <BaseTableGrid
        rows={[]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onPreviewColumnOrder={() => {}}
        onReorderColumns={() => {}}
        onRefresh={async () => {}}
      />,
    );
    mockHeaderRects(container, { "file.name": 180, status: 140 });

    const statusHeader = container.querySelector('[data-reflow-key="status"]') as HTMLElement;
    statusHeader.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 200, clientY: 10, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 250, clientY: 70 }));

    await waitFor(() => {
      const ghost = document.body.querySelector(
        '[data-column-drag-ghost="status"]',
      ) as HTMLElement | null;
      expect(ghost).not.toBeNull();
      expect(container.contains(ghost)).toBe(false);
      expect(ghost?.style.transform).toContain("translate3d(230px, 0px, 0)");
    });
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 250, clientY: 70 }));
    expect(document.body.querySelector('[data-column-drag-ghost="status"]')).toBeNull();
  });

  it("paints every column and row boundary from the shared sash, never layout-border opacity", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ];
    const row: BaseRow = { path: "a.md", cells: {}, group: null };
    const { container } = render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onRefresh={async () => {}}
      />,
    );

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
    const { container } = render(
      <BaseTableGrid
        rows={[]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="200px 140px"
        onRowClick={() => {}}
        onResizeColumn={onResizeColumn}
        onRefresh={async () => {}}
      />,
    );
    mockHeaderRects(container, { "file.name": 200, status: 140 });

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
    render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onOpenPath={onOpenPath}
        onSortColumn={onSortColumn}
        onRefresh={async () => {}}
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
    const editor = mockEditor([row]);
    const apply = editor.apply;

    render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 100px 140px"
        onRowClick={() => {}}
        editor={editor}
        onRefresh={async () => {}}
      />,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Done" }));
    expect(apply).toHaveBeenCalledWith({ propertyId: "done", rowKeys: ["notes/task.md"], edit: {
      kind: "set",
      value: { type: "checkbox", value: true },
    } });

    const statusCell = screen.getByText("todo").closest("[data-cell='status']")!;
    fireEvent.click(statusCell);
    fireEvent.keyDown(statusCell, { key: "F2" });
    const input = (await screen.findByLabelText("Edit Status")) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "in-progress" } });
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
    const emptyRow: BaseRow = {
      path: "notes/b.md",
      cells: {
        "file.name": { type: "text", value: "b" },
        status: { type: "text", value: "" },
      },
      group: "null:",
    };
    const { container } = render(
      <BaseTableGrid
        rows={[row, emptyRow]}
        groups={[
          {
            id: "string:todo",
            label: "todo",
            count: 1,
            key: { type: "text", value: "todo" },
          },
          {
            id: "null:",
            label: "",
            count: 1,
            key: { type: "null" },
          },
        ]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        onDropToGroup={onDropToGroup}
        onRefresh={async () => {}}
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
    fireEvent.dragStart(container.querySelector('[data-table-row="notes/a.md"]')!, {
      dataTransfer,
    });

    const doneHeader = container.querySelector('[data-base-group="string:todo"]')!;
    fireEvent.drop(doneHeader, { dataTransfer });
    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md", { type: "text", value: "todo" });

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
    const editor = mockEditor([row]);
    const apply = editor.apply;

    render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        editor={editor}
        onRefresh={async () => {}}
      />,
    );

    const statusCell = screen.getByText("todo").closest("[data-cell='status']")!;
    fireEvent.click(statusCell);
    fireEvent.keyDown(statusCell, { key: "F2" });

    expect(screen.queryByRole("textbox", { name: "Edit Status" })).toBeNull();
    const trigger = await screen.findByRole("combobox", { name: "Edit Status" });
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const done = await screen.findByRole("option", { name: "done" });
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

    const statusCell = screen.getByText("blocked").closest("[data-cell='status']")!;
    fireEvent.click(statusCell);
    fireEvent.keyDown(statusCell, { key: "F2" });
    const input = (await screen.findByRole("combobox", {
      name: "Edit Status",
    })) as HTMLInputElement;
    expect(input.value).toBe("blocked");
    fireEvent.input(input, { target: { value: "" } });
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
    const editor = mockEditor([row]);

    render(
      <BaseTableGrid
        rows={[row]}
        groups={[]}
        columns={columns}
        gridTemplateColumns="180px 140px"
        onRowClick={() => {}}
        editor={editor}
        onRefresh={async () => {}}
      />,
    );

    const sectionCell = screen.getByText("Inbox").closest("[data-cell='section']")!;
    fireEvent.click(sectionCell);
    fireEvent.keyDown(sectionCell, { key: "F2" });
    expect(screen.queryByLabelText("Edit Section")).toBeNull();
    expect(screen.getByText("Inbox")).toBeInTheDocument();
  });

  it("commits and moves down/up on Tab/Shift-Tab inside the table editor", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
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

    const firstInput = (await screen.findByRole("combobox", {
      name: "Edit Status",
    })) as HTMLInputElement;
    fireEvent.input(firstInput, { target: { value: "shipped" } });
    fireEvent.keyDown(firstInput, { key: "Tab" });

    await waitFor(() => {
      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply).toHaveBeenCalledWith({ propertyId: "status", rowKeys: ["notes/a.md"], edit: {
        kind: "set",
        value: { type: "text", value: "shipped" },
      } });
    });

    const secondInput = (await screen.findByRole("combobox", {
      name: "Edit Status",
    })) as HTMLInputElement;
    expect(secondInput).not.toBe(firstInput);
    expect(secondInput.value).toBe("review");

    fireEvent.blur(firstInput);
    expect(apply).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(secondInput, { key: "Tab", shiftKey: true });
    await waitFor(() => {
      const backInput = screen.getByRole("combobox", {
        name: "Edit Status",
      }) as HTMLInputElement;
      expect(backInput.value).toBe("draft");
    });
  });

  it("cycles a focused task-status cell on Space without opening the picker", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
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
  });

  it("prefetches the full selection so clear covers a previously unloaded row", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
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
    const firstStatus = screen.getByText("draft-a").closest("[data-cell='status']")!;
    const lastStatus = screen.getByText("draft-c").closest("[data-cell='status']")!;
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
  });

  it("keeps the draft and its row identity when a refresh reorders rows mid-edit", async () => {
    installViewServices({ openNote: vi.fn() } as unknown as ViewServices);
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

    const firstStatus = screen.getByText("draft").closest("[data-cell='status']")!;
    fireEvent.click(firstStatus);
    fireEvent.keyDown(firstStatus, { key: "F2" });
    const input = (await screen.findByRole("combobox", {
      name: "Edit Status",
    })) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "draftX" } });

    const rowARefreshed: BaseRow = {
      ...rowA,
      cells: { ...rowA.cells, status: { type: "text", value: "external-A" } },
    };
    rerender(<BaseTableGrid {...gridProps} rows={[rowB, rowARefreshed]} />);

    const inputAfter = (await screen.findByRole("combobox", {
      name: "Edit Status",
    })) as HTMLInputElement;
    expect(inputAfter.value).toBe("draftX");

    fireEvent.keyDown(inputAfter, { key: "Enter" });
    await waitFor(() => {
      expect(editor.apply).toHaveBeenCalledWith({
        propertyId: "status",
        rowKeys: ["notes/a.md"],
        edit: { kind: "set", value: { type: "text", value: "draftX" } },
      });
    });
  });
});
