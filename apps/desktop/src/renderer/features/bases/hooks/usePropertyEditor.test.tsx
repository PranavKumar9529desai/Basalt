import { useEffect, useRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { deriveValueOptions, mergeTagOptions } from "../lib/valueOptions";
import type { BaseRow } from "../types";
import {
  createPropertyEditorController,
  type PropertyEditorController,
  type PropertyEditorOptions,
} from "../lib/propertyEditorController";

function usePropertyEditor(
  options: PropertyEditorOptions & { containerRef?: { current: HTMLElement | null } } = {},
): PropertyEditorController {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [, bump] = useState(0);
  const [controller] = useState(() =>
    createPropertyEditorController({
      rows: options.rows,
      editablePropertyIds: options.editablePropertyIds,
      container: options.containerRef?.current ?? null,
      onRefresh: async () => { await optionsRef.current.onRefresh?.(); },
      onNotice: (message) => optionsRef.current.onNotice?.(message),
      onChange: () => bump((value) => value + 1),
    }),
  );
  useEffect(() => () => controller.dispose(), [controller]);
  controller.updateContext({
    rows: options.rows,
    editablePropertyIds: options.editablePropertyIds,
    container: options.containerRef?.current,
  });
  return controller;
}

const mutateBasePropertiesMock = vi.fn();

vi.mock("../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/commands")>();
  return {
    ...original,
    mutateBaseProperties: (args: unknown) => mutateBasePropertiesMock(args),
  };
});

function makeRow(path: string, cells: BaseRow["cells"]): BaseRow {
  return {
    path,
    cells,
    group: null,
    is_folder: false,
  };
}

describe("usePropertyEditor", () => {
  let flushNoteIfDirty: ReturnType<typeof vi.fn>;
  let reloadNote: ReturnType<typeof vi.fn>;
  let emitLifecycleEvent: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mutateBasePropertiesMock.mockReset();
    flushNoteIfDirty = vi.fn().mockResolvedValue(undefined);
    reloadNote = vi.fn();
    emitLifecycleEvent = vi.fn();
    installViewServices({
      getOpenTabPaths: () => new Set(["notes/open.md"]),
      flushNoteIfDirty,
      reloadNote,
      emitLifecycleEvent,
    } as unknown as ViewServices);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("flushes dirty open tabs before mutating and reloads them after, without dead custom events", async () => {
    const customEventSpy = vi.fn();
    window.addEventListener("basalt:reload-note", customEventSpy);

    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/open.md",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "done" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    const { result } = renderHook(() =>
      usePropertyEditor({
        rows: [
          makeRow("notes/open.md", { status: { type: "text", value: "todo" } }),
        ],
      }),
    );
    await act(async () => {
      await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/open.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(flushNoteIfDirty).toHaveBeenCalledWith("notes/open.md");
    expect(reloadNote).toHaveBeenCalledWith("notes/open.md");
    expect(customEventSpy).not.toHaveBeenCalled();
    expect(emitLifecycleEvent).not.toHaveBeenCalled();
    window.removeEventListener("basalt:reload-note", customEventSpy);
  });

  it("blocks undo with a non-destructive notice when the property was modified elsewhere", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/a.md",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "doing" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    const initialRows = [
      makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
    ];
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows, onNotice }),
      { initialProps: { rows: initialRows } },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md"],
        edit: { kind: "set", value: { type: "text", value: "doing" } },
      });
    });

    expect(result.current.canUndo).toBe(true);
    mutateBasePropertiesMock.mockClear();

    // Simulate external modification to "done" before undo.
    rerender({
      rows: [
        makeRow("notes/a.md", { status: { type: "text", value: "done" } }),
      ],
    });

    let undone = true;
    await act(async () => {
      undone = await result.current.undo();
    });

    expect(undone).toBe(false);
    expect(mutateBasePropertiesMock).not.toHaveBeenCalled();
    expect(onNotice).toHaveBeenCalledWith(
      'Cannot undo "status" on a.md: property was modified elsewhere.',
    );
    expect(result.current.canUndo).toBe(true);
  });

  it("undoes and redoes when the current row value matches the expected history value", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/a.md",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "doing" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows, onNotice }),
      {
        initialProps: {
          rows: [
            makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
          ],
        },
      },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md"],
        edit: { kind: "set", value: { type: "text", value: "doing" } },
      });
    });

    rerender({
      rows: [
        makeRow("notes/a.md", { status: { type: "text", value: "doing" } }),
      ],
    });

    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.canRedo).toBe(true);

    rerender({
      rows: [
        makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
      ],
    });

    let redone = false;
    await act(async () => {
      redone = await result.current.redo();
    });
    expect(redone).toBe(true);
    expect(onNotice).not.toHaveBeenCalled();
  });

  it("sends the row id for task rows and replays it on undo", async () => {
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "One",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "done" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    const taskRow = (status: string): BaseRow => ({
      ...makeRow("notes/a.md", {
        description: { type: "text", value: "One" },
        status: { type: "text", value: status },
      }),
      row_id: "notes/a.md#3",
    });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows }),
      { initialProps: { rows: [taskRow("todo")] } },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md#3"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).toHaveBeenCalledWith({
      mutations: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "One",
          property: "status",
          op: { op: "set", value: { type: "text", value: "done" } },
        },
      ],
    });
    mutateBasePropertiesMock.mockClear();

    rerender({ rows: [taskRow("done")] });
    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });

    expect(undone).toBe(true);
    expect(mutateBasePropertiesMock).toHaveBeenCalledWith({
      mutations: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "One",
          property: "status",
          op: { op: "set", value: { type: "text", value: "todo" } },
        },
      ],
    });
  });

  it("redo of a description edit guards with the pre-undo description", async () => {
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "Two",
          key: "description",
          previousValue: { type: "text", value: "One" },
          newValue: { type: "text", value: "Two" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    const taskRow = (description: string): BaseRow => ({
      ...makeRow("notes/a.md", {
        description: { type: "text", value: description },
        status: { type: "text", value: "todo" },
      }),
      row_id: "notes/a.md#3",
    });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows }),
      { initialProps: { rows: [taskRow("One")] } },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "description",
        rowKeys: ["notes/a.md#3"],
        edit: { kind: "set", value: { type: "text", value: "Two" } },
      });
    });
    expect(mutateBasePropertiesMock).toHaveBeenCalledWith({
      mutations: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "One",
          property: "description",
          op: { op: "set", value: { type: "text", value: "Two" } },
        },
      ],
    });
    mutateBasePropertiesMock.mockClear();

    rerender({ rows: [taskRow("Two")] });
    await act(async () => {
      await result.current.undo();
    });
    expect(mutateBasePropertiesMock).toHaveBeenCalledWith({
      mutations: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "Two",
          property: "description",
          op: { op: "set", value: { type: "text", value: "One" } },
        },
      ],
    });
    mutateBasePropertiesMock.mockClear();

    rerender({ rows: [taskRow("One")] });
    await act(async () => {
      await result.current.redo();
    });
    expect(mutateBasePropertiesMock).toHaveBeenCalledWith({
      mutations: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          expectedLine: "One",
          property: "description",
          op: { op: "set", value: { type: "text", value: "Two" } },
        },
      ],
    });
  });
});

describe("usePropertyEditor partial-skip history", () => {
  beforeEach(() => {
    mutateBasePropertiesMock.mockReset();
    installViewServices({
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps remaining entries redoable when one undo entry returns staleRow", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 2,
      undoEntries: ["notes/a.md", "notes/b.md"].map((path) => ({
        path,
        rowId: path,
        key: "status",
        previousValue: { type: "text", value: "todo" },
        newValue: { type: "text", value: "done" },
      })),
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const todoRows = ["notes/a.md", "notes/b.md"].map((path) =>
      makeRow(path, { status: { type: "text", value: "todo" } }),
    );
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows, onNotice }),
      { initialProps: { rows: todoRows } },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md", "notes/b.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });
    expect(result.current.canUndo).toBe(true);

    rerender({
      rows: todoRows.map((row) =>
        makeRow(row.path, { status: { type: "text", value: "done" } }),
      ),
    });
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [
        {
          path: "notes/b.md",
          rowId: "notes/b.md",
          property: "status",
          code: "staleRow",
          message: "stale b during undo",
        },
      ],
    });

    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });

    expect(undone).toBe(true);
    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(2);
    const undoMutations = mutateBasePropertiesMock.mock.calls[1][0]
      .mutations as Array<{ rowId?: string }>;
    expect(undoMutations.map((mutation) => mutation.rowId)).toEqual([
      "notes/b.md",
      "notes/a.md",
    ]);
    expect(onNotice).toHaveBeenCalledWith(
      expect.stringContaining("skipped during undo"),
    );
    expect(onNotice).toHaveBeenCalledWith(
      expect.stringContaining("stale b during undo"),
    );
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);

    rerender({
      rows: [
        makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
        makeRow("notes/b.md", { status: { type: "text", value: "done" } }),
      ],
    });
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    let redone = false;
    await act(async () => {
      redone = await result.current.redo();
    });

    expect(redone).toBe(true);
    const redoMutations = mutateBasePropertiesMock.mock.calls[2][0]
      .mutations as Array<{ rowId?: string; op: unknown }>;
    expect(redoMutations).toEqual([
      {
        path: "notes/a.md",
        rowId: "notes/a.md",
        expectedLine: undefined,
        property: "status",
        op: { op: "set", value: { type: "text", value: "done" } },
      },
    ]);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
  });

  it("reports skipped cells from a paste-style mutate batch while applying the valid ones", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 1,
      undoEntries: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "done" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [
        {
          path: "notes/b.md",
          rowId: "notes/b.md",
          property: "status",
          code: "staleRow",
          message: "stale b during paste",
        },
      ],
    });
    const { result } = renderHook(() =>
      usePropertyEditor({
        rows: [
          makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
          makeRow("notes/b.md", { status: { type: "text", value: "todo" } }),
        ],
        onNotice,
      }),
    );

    let mutated: unknown;
    await act(async () => {
      mutated = await result.current.mutate([
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          property: "status",
          op: { op: "set", value: { type: "text", value: "done" } },
        },
        {
          path: "notes/b.md",
          rowId: "notes/b.md",
          property: "status",
          op: { op: "set", value: { type: "text", value: "done" } },
        },
      ]);
    });

    expect(mutated).toMatchObject({ applied: 1 });
    expect(result.current.canUndo).toBe(true);
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(onNotice.mock.calls[0][0]).toContain("1 skipped");
    expect(onNotice.mock.calls[0][0]).toContain("stale row");
  });

  it("keeps the applied property redoable when undo skips another property on the same row", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 2,
      undoEntries: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          key: "status",
          previousValue: { type: "text", value: "todo" },
          newValue: { type: "text", value: "done" },
        },
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          key: "priority",
          previousValue: { type: "text", value: "low" },
          newValue: { type: "text", value: "high" },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows, onNotice }),
      {
        initialProps: {
          rows: [
            makeRow("notes/a.md", {
              status: { type: "text", value: "todo" },
              priority: { type: "text", value: "low" },
            }),
          ],
        },
      },
    );

    await act(async () => {
      await result.current.mutate([
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          property: "status",
          op: { op: "set", value: { type: "text", value: "done" } },
        },
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          property: "priority",
          op: { op: "set", value: { type: "text", value: "high" } },
        },
      ]);
    });
    expect(result.current.canUndo).toBe(true);

    rerender({
      rows: [
        makeRow("notes/a.md", {
          status: { type: "text", value: "done" },
          priority: { type: "text", value: "high" },
        }),
      ],
    });
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md",
          property: "priority",
          code: "staleRow",
          message: "stale priority during undo",
        },
      ],
    });

    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.canRedo).toBe(true);

    rerender({
      rows: [
        makeRow("notes/a.md", {
          status: { type: "text", value: "todo" },
          priority: { type: "text", value: "high" },
        }),
      ],
    });
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [],
    });

    let redone = false;
    await act(async () => {
      redone = await result.current.redo();
    });
    expect(redone).toBe(true);
    const redoMutations = mutateBasePropertiesMock.mock.calls[2][0]
      .mutations as Array<{ property: string }>;
    expect(redoMutations.map((mutation) => mutation.property)).toEqual([
      "status",
    ]);
  });
});

describe("usePropertyEditor apply", () => {
  beforeEach(() => {
    mutateBasePropertiesMock.mockReset();
    installViewServices({
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("derives options from the latest rows snapshot through the hook", () => {
    const taskRow: BaseRow = {
      ...makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
      row_id: "notes/a.md#3",
    };
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows }),
      { initialProps: { rows: [taskRow] } },
    );
    const taskOptions = result.current.options({
      propertyId: "status",
      rowKey: "notes/a.md#3",
    });
    expect(taskOptions.freeText).toBe(false);
    expect(taskOptions.values).toHaveLength(5);

    rerender({
      rows: [
        makeRow("notes/a.md", { status: { type: "text", value: "blocked" } }),
      ],
    });
    const fileOptions = result.current.options({
      propertyId: "status",
      rowKey: "notes/a.md",
    });
    expect(fileOptions.freeText).toBe(true);
    expect(fileOptions.values.map((option) => option.value)).toContain(
      "blocked",
    );
  });

  it("memoises options for a rows snapshot and re-derives for a new snapshot identity", () => {
    const rows = [
      makeRow("notes/a.md", { status: { type: "text", value: "blocked" } }),
      makeRow("notes/b.md", { status: { type: "text", value: "doing" } }),
    ];
    const { result, rerender } = renderHook(
      ({ rows: current }: { rows: BaseRow[] }) =>
        usePropertyEditor({ rows: current }),
      { initialProps: { rows } },
    );
    const request = { propertyId: "status", rowKey: "notes/a.md" };
    const first = result.current.options(request);
    expect(result.current.options(request)).toBe(first);

    rerender({ rows: [...rows] });
    const rederived = result.current.options(request);
    expect(rederived).not.toBe(first);
    expect(rederived).toEqual(first);
    expect(result.current.options(request)).toBe(rederived);
  });

  it("merges vault tags ahead of visible-row values through the hook options path", () => {
    const rows = [
      makeRow("notes/a.md", {
        "file.tags": {
          type: "list",
          items: [{ type: "text", value: "work" }],
        },
      }),
      makeRow("notes/b.md", {
        "file.tags": {
          type: "list",
          items: [{ type: "text", value: "home" }],
        },
      }),
    ];
    const { result } = renderHook(() => usePropertyEditor({ rows }));
    const options = result.current.options({
      propertyId: "file.tags",
      rowKey: "notes/a.md",
      vaultTags: ["#vault-only"],
    });
    expect(options.values.map((option) => option.value)).toEqual([
      "vault-only",
      "home",
    ]);
  });

  it("refuses a task row without a stale-line guard without reaching the transport", async () => {
    const unguardedTaskRow: BaseRow = {
      ...makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
      row_id: "notes/a.md#3",
    };
    const { result } = renderHook(() =>
      usePropertyEditor({ rows: [unguardedTaskRow] }),
    );

    let applied: unknown;
    await act(async () => {
      applied = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md#3"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).not.toHaveBeenCalled();
    expect(applied).toMatchObject({
      applied: [],
      rejected: [{ rowKey: "notes/a.md#3", code: "missing-guard" }],
    });
  });

  it("returns per-row refusals for unknown, folder, and read-only rows without reaching the transport", async () => {
    const folderRow: BaseRow = {
      ...makeRow("notes/folder", { status: { type: "text", value: "todo" } }),
      is_folder: true,
    };
    const { result } = renderHook(() =>
      usePropertyEditor({
        rows: [
          makeRow("notes/a.md", { status: { type: "text", value: "todo" } }),
          folderRow,
        ],
        editablePropertyIds: new Set(["status"]),
      }),
    );

    let unknownResult: unknown;
    await act(async () => {
      unknownResult = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/b.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });
    expect(unknownResult).toMatchObject({
      applied: [],
      rejected: [{ rowKey: "notes/b.md", code: "unknown-row" }],
    });

    let folderResult: unknown;
    await act(async () => {
      folderResult = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/folder"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });
    expect(folderResult).toMatchObject({
      applied: [],
      rejected: [{ rowKey: "notes/folder", code: "folder-row" }],
    });

    let readOnlyResult: unknown;
    await act(async () => {
      readOnlyResult = await result.current.apply({
        propertyId: "file.name",
        rowKeys: ["notes/a.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });
    expect(readOnlyResult).toMatchObject({
      applied: [],
      rejected: [{ rowKey: "notes/a.md", code: "read-only-property" }],
    });
    expect(mutateBasePropertiesMock).not.toHaveBeenCalled();
  });

  it("applies a bulk edit in one transport call as one undo step", async () => {
    const paths = ["notes/a.md", "notes/b.md", "notes/c.md"];
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 3,
      undoEntries: paths.map((path) => ({
        path,
        key: "status",
        previousValue: { type: "text", value: "todo" },
        newValue: { type: "text", value: "done" },
      })),
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const todoRows = paths.map((path) =>
      makeRow(path, { status: { type: "text", value: "todo" } }),
    );
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyEditor({ rows }),
      { initialProps: { rows: todoRows } },
    );

    let appliedResult: unknown;
    await act(async () => {
      appliedResult = await result.current.apply({
        propertyId: "status",
        rowKeys: paths,
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(1);
    const sent = mutateBasePropertiesMock.mock.calls[0][0].mutations as Array<{
      path: string;
      rowId?: string;
      property: string;
    }>;
    expect(sent.map((entry) => entry.path)).toEqual(paths);
    expect(sent.map((entry) => entry.rowId)).toEqual(paths);
    expect(appliedResult).toEqual({ applied: paths, rejected: [] });
    expect(result.current.canUndo).toBe(true);

    rerender({
      rows: paths.map((path) =>
        makeRow(path, { status: { type: "text", value: "done" } }),
      ),
    });
    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.canRedo).toBe(true);
    expect(result.current.canUndo).toBe(false);
  });

  it("renders the skip report from one transport call and undoes only the applied subset", async () => {
    mutateBasePropertiesMock.mockResolvedValueOnce({
      applied: 2,
      undoEntries: ["notes/a.md", "notes/c.md"].map((path) => ({
        path,
        key: "status",
        previousValue: { type: "text", value: "todo" },
        newValue: { type: "text", value: "done" },
      })),
      bodyTagsReadOnly: [],
      skipped: [
        {
          path: "notes/b.md",
          rowId: "notes/b.md",
          property: "status",
          code: "staleRow",
          message: "stale b",
        },
      ],
    });
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 2,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const rows = ["notes/a.md", "notes/b.md", "notes/c.md"].map((path) =>
      makeRow(path, { status: { type: "text", value: "todo" } }),
    );
    const { result, rerender } = renderHook(
      ({ rows: current }: { rows: BaseRow[] }) =>
        usePropertyEditor({ rows: current }),
      { initialProps: { rows } },
    );

    let appliedResult: unknown;
    await act(async () => {
      appliedResult = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md", "notes/b.md", "notes/c.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(1);
    expect(appliedResult).toEqual({
      applied: ["notes/a.md", "notes/c.md"],
      rejected: [{ rowKey: "notes/b.md", code: "staleRow", message: "stale b" }],
    });
    expect(result.current.canUndo).toBe(true);

    rerender({
      rows: rows.map((row) =>
        row.path === "notes/b.md"
          ? row
          : makeRow(row.path, { status: { type: "text", value: "done" } }),
      ),
    });
    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });

    expect(undone).toBe(true);
    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(2);
    const undoMutations = mutateBasePropertiesMock.mock.calls[1][0]
      .mutations as Array<{ path: string }>;
    expect(undoMutations.map((mutation) => mutation.path)).toEqual([
      "notes/c.md",
      "notes/a.md",
    ]);
    expect(result.current.canUndo).toBe(false);
  });

  it("refuses every row from one call when the transport throws", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockRejectedValue(new Error("batch rejected"));
    const rows = ["notes/a.md", "notes/b.md"].map((path) =>
      makeRow(path, { status: { type: "text", value: "todo" } }),
    );
    const { result } = renderHook(() => usePropertyEditor({ rows, onNotice }));

    let appliedResult: unknown;
    await act(async () => {
      appliedResult = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md", "notes/b.md"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(1);
    expect(appliedResult).toEqual({
      applied: [],
      rejected: [
        { rowKey: "notes/a.md", code: "transport", message: "batch rejected" },
        { rowKey: "notes/b.md", code: "transport", message: "batch rejected" },
      ],
    });
    expect(onNotice).toHaveBeenCalledWith("batch rejected");
    expect(result.current.canUndo).toBe(false);
  });

  it("consumes the same skip report for a single-cell edit", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 0,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [
        {
          path: "notes/a.md",
          rowId: "notes/a.md#3",
          property: "status",
          code: "staleRow",
          message: "stale line",
        },
      ],
    });
    const taskRow: BaseRow = {
      ...makeRow("notes/a.md", {
        description: { type: "text", value: "One" },
        status: { type: "text", value: "todo" },
      }),
      row_id: "notes/a.md#3",
    };
    const { result } = renderHook(() =>
      usePropertyEditor({ rows: [taskRow], onNotice }),
    );

    let appliedResult: unknown;
    await act(async () => {
      appliedResult = await result.current.apply({
        propertyId: "status",
        rowKeys: ["notes/a.md#3"],
        edit: { kind: "set", value: { type: "text", value: "done" } },
      });
    });

    expect(mutateBasePropertiesMock).toHaveBeenCalledTimes(1);
    expect(appliedResult).toEqual({
      applied: [],
      rejected: [
        { rowKey: "notes/a.md#3", code: "staleRow", message: "stale line" },
      ],
    });
    expect(onNotice).toHaveBeenCalledWith("stale line");
    expect(result.current.canUndo).toBe(false);
  });
});

describe("deriveValueOptions", () => {
  const taskRow = (status: string, priority = "high"): BaseRow => ({
    path: "notes/a.md",
    row_id: "notes/a.md#3",
    cells: {
      description: { type: "text", value: "One" },
      status: { type: "text", value: status },
      priority: { type: "text", value: priority },
    },
    group: null,
    is_folder: false,
  });

  it("returns the closed canonical status set for a task row", () => {
    const options = deriveValueOptions({
      propertyId: "status",
      rows: [taskRow("todo")],
      rowKey: "notes/a.md#3",
    });
    expect(options.freeText).toBe(false);
    expect(options.editorKind).toBe("select");
    expect(options.values.map((option) => option.value)).toEqual([
      "todo",
      "in_progress",
      "on_hold",
      "done",
      "cancelled",
    ]);
  });

  it("returns the closed canonical priority set for a task row", () => {
    const options = deriveValueOptions({
      propertyId: "priority",
      rows: [taskRow("todo")],
      rowKey: "notes/a.md#3",
    });
    expect(options.freeText).toBe(false);
    expect(options.values.map((option) => option.value)).toEqual([
      "highest",
      "high",
      "medium",
      "low",
      "lowest",
    ]);
  });

  it("puts canonical values first for a file row, then observed values, keeping the current custom value", () => {
    const rows = [
      makeRow("notes/a.md", { status: { type: "text", value: "blocked" } }),
      makeRow("notes/b.md", { status: { type: "text", value: "doing" } }),
      makeRow("notes/c.md", { status: { type: "text", value: "todo" } }),
    ];
    const options = deriveValueOptions({
      propertyId: "status",
      rows,
      rowKey: "notes/a.md",
    });
    expect(options.freeText).toBe(true);
    expect(options.values.map((option) => option.value)).toEqual([
      "todo",
      "in_progress",
      "on_hold",
      "done",
      "cancelled",
      "blocked",
      "doing",
    ]);
  });

  it("always includes the current custom value even when it is not among the loaded rows", () => {
    const options = deriveValueOptions({
      propertyId: "status",
      rows: [],
      rowKey: "notes/a.md",
      currentValue: { type: "text", value: "blocked" },
    });
    expect(options.values.map((option) => option.value)).toContain("blocked");
    expect(options.values.map((option) => option.value).slice(0, 5)).toEqual([
      "todo",
      "in_progress",
      "on_hold",
      "done",
      "cancelled",
    ]);
  });

  it("excludes already-present items from tag/list options", () => {
    const rows = [
      makeRow("notes/a.md", {
        "file.tags": {
          type: "list",
          items: [
            { type: "text", value: "work" },
            { type: "text", value: "urgent" },
          ],
        },
      }),
      makeRow("notes/b.md", {
        "file.tags": {
          type: "list",
          items: [
            { type: "text", value: "home" },
            { type: "text", value: "work" },
          ],
        },
      }),
    ];
    const options = deriveValueOptions({
      propertyId: "file.tags",
      rows,
      rowKey: "notes/a.md",
    });
    expect(options.editorKind).toBe("list");
    expect(options.freeText).toBe(true);
    expect(options.values.map((option) => option.value)).toEqual(["home"]);
  });

  it("caps observed values deterministically", () => {
    const rows = Array.from({ length: 25 }, (_, index) =>
      makeRow(`notes/n${index}.md`, {
        topic: { type: "text", value: `v${String(index).padStart(2, "0")}` },
      }),
    );
    const options = deriveValueOptions({ propertyId: "topic", rows });
    const values = options.values.map((option) => option.value);
    expect(values).toHaveLength(20);
    expect(values[0]).toBe("v00");
    expect(values[19]).toBe("v19");
  });

  it("merges vault tags ahead of visible-row values, excluding present items", () => {
    const merged = mergeTagOptions(
      ["#vault-only", "work", "alpha"],
      [
        { value: "home", label: "home" },
        { value: "alpha", label: "alpha" },
      ],
      ["work"],
    );
    expect(merged.map((option) => option.value)).toEqual([
      "vault-only",
      "alpha",
      "home",
    ]);
  });

  it("puts vault tags first in tag options and still excludes the current row items", () => {
    const rows = [
      makeRow("notes/a.md", {
        "file.tags": {
          type: "list",
          items: [{ type: "text", value: "work" }],
        },
      }),
      makeRow("notes/b.md", {
        "file.tags": {
          type: "list",
          items: [{ type: "text", value: "home" }],
        },
      }),
    ];
    const options = deriveValueOptions({
      propertyId: "file.tags",
      rows,
      rowKey: "notes/a.md",
      vaultTags: ["#vault-only", "work", "zzz"],
    });
    expect(options.values.map((option) => option.value)).toEqual([
      "vault-only",
      "zzz",
      "home",
    ]);
  });
});


describe("usePropertyEditor inline-field target hints", () => {
  beforeEach(() => {
    mutateBasePropertiesMock.mockReset();
    installViewServices({
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("allows an InlineField descriptor edit and forwards target hints on undo and redo", async () => {
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [
        {
          path: "notes/inline.md",
          target: "inlineBody",
          key: "rating",
          previousValue: { type: "number", value: 3 },
          newValue: { type: "number", value: 5 },
        },
      ],
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const row = (rating: number): BaseRow =>
      makeRow("notes/inline.md", { rating: { type: "number", value: rating } });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) =>
        usePropertyEditor({ rows, editablePropertyIds: new Set(["rating"]) }),
      { initialProps: { rows: [row(3)] } },
    );

    await act(async () => {
      await result.current.apply({
        propertyId: "rating",
        rowKeys: ["notes/inline.md"],
        edit: { kind: "set", value: { type: "number", value: 5 } },
      });
    });
    const firstMutation = mutateBasePropertiesMock.mock.calls[0][0].mutations[0];
    expect(firstMutation).toMatchObject({
      path: "notes/inline.md",
      property: "rating",
      op: { op: "set", value: { type: "number", value: 5 } },
    });
    expect(firstMutation).not.toHaveProperty("target");

    rerender({ rows: [row(5)] });
    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });
    expect(undone).toBe(true);
    const undoMutation = mutateBasePropertiesMock.mock.calls[1][0].mutations[0];
    expect(undoMutation).toMatchObject({
      path: "notes/inline.md",
      property: "rating",
      target: "inlineBody",
      op: { op: "set", value: { type: "number", value: 3 } },
    });

    rerender({ rows: [row(3)] });
    let redone = false;
    await act(async () => {
      redone = await result.current.redo();
    });
    expect(redone).toBe(true);
    const redoMutation = mutateBasePropertiesMock.mock.calls[2][0].mutations[0];
    expect(redoMutation).toMatchObject({
      path: "notes/inline.md",
      property: "rating",
      target: "inlineBody",
      op: { op: "set", value: { type: "number", value: 5 } },
    });
  });
});
