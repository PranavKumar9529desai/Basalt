import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseRow } from "../types";
import { usePropertyMutation } from "./usePropertyMutation";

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

describe("usePropertyMutation", () => {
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
    });

    const { result } = renderHook(() => usePropertyMutation());
    await act(async () => {
      await result.current.mutateCell("notes/open.md", "status", {
        op: "set",
        value: { type: "text", value: "done" },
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
    });

    const initialRows = [makeRow("notes/a.md", { status: { type: "text", value: "todo" } })];
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyMutation({ rows, onNotice }),
      { initialProps: { rows: initialRows } },
    );

    await act(async () => {
      await result.current.mutateCell("notes/a.md", "status", {
        op: "set",
        value: { type: "text", value: "doing" },
      });
    });

    expect(result.current.canUndo).toBe(true);
    mutateBasePropertiesMock.mockClear();

    // Simulate external modification to "done" before undo.
    rerender({
      rows: [makeRow("notes/a.md", { status: { type: "text", value: "done" } })],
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
    });

    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyMutation({ rows, onNotice }),
      {
        initialProps: {
          rows: [makeRow("notes/a.md", { status: { type: "text", value: "todo" } })],
        },
      },
    );

    await act(async () => {
      await result.current.mutateCell("notes/a.md", "status", {
        op: "set",
        value: { type: "text", value: "doing" },
      });
    });

    rerender({
      rows: [makeRow("notes/a.md", { status: { type: "text", value: "doing" } })],
    });

    let undone = false;
    await act(async () => {
      undone = await result.current.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.canRedo).toBe(true);

    rerender({
      rows: [makeRow("notes/a.md", { status: { type: "text", value: "todo" } })],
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
    });

    const taskRow = (status: string): BaseRow => ({
      ...makeRow("notes/a.md", {
        description: { type: "text", value: "One" },
        status: { type: "text", value: status },
      }),
      row_id: "notes/a.md#3",
    });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyMutation({ rows }),
      { initialProps: { rows: [taskRow("todo")] } },
    );

    await act(async () => {
      await result.current.mutateCell("notes/a.md#3", "status", {
        op: "set",
        value: { type: "text", value: "done" },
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

  it("dropToGroup sends the row id for task rows and refuses folder moves", async () => {
    const onNotice = vi.fn();
    mutateBasePropertiesMock.mockResolvedValue({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
    });
    const taskRow: BaseRow = {
      ...makeRow("notes/a.md", {
        description: { type: "text", value: "One" },
        status: { type: "text", value: "todo" },
      }),
      row_id: "notes/a.md#3",
    };
    const { result } = renderHook(() =>
      usePropertyMutation({ rows: [taskRow], onNotice }),
    );

    await act(async () => {
      result.current.dropToGroup("status", "notes/a.md#3", "done");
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

    await act(async () => {
      result.current.dropToGroup("file.folder", "notes/a.md#3", "archive");
    });
    expect(mutateBasePropertiesMock).not.toHaveBeenCalled();
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining("containing note"));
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
    });

    const taskRow = (description: string): BaseRow => ({
      ...makeRow("notes/a.md", {
        description: { type: "text", value: description },
        status: { type: "text", value: "todo" },
      }),
      row_id: "notes/a.md#3",
    });
    const { result, rerender } = renderHook(
      ({ rows }: { rows: BaseRow[] }) => usePropertyMutation({ rows }),
      { initialProps: { rows: [taskRow("One")] } },
    );

    await act(async () => {
      await result.current.mutateCell("notes/a.md#3", "description", {
        op: "set",
        value: { type: "text", value: "Two" },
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
