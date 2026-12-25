import { useEffect, useRef, useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "@workspace/ui/components/ui/button";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";
import type {
  NotePropertyMutation,
  PropertyUndoPayload,
} from "../lib/commands";
import {
  createPropertyEditorController,
  type PropertyApplyRequest,
  type PropertyApplyResult,
  type PropertyEditorController,
  type PropertyEditorOptions,
} from "../lib/propertyEditorController";
import { deriveValueOptions } from "../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../types";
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
  controller.updateContext({
    rows: options.rows,
    editablePropertyIds: options.editablePropertyIds,
    container: options.containerRef?.current,
  });
  return controller;
}

import {
  mountBulkEditBar,
  type NativeBulkEditBarHandle,
  type NativeBulkEditBarOptions,
} from "./native/bulkEditBar";

type BulkEditBarProps = Omit<NativeBulkEditBarOptions, "onNotice"> & {
  onNotice?: (message: string | null) => void;
};

function BulkEditBar(props: BulkEditBarProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeBulkEditBarHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const input: NativeBulkEditBarOptions = {
      ...propsRef.current,
      onNotice: (message) => propsRef.current.onNotice?.(message),
    };
    const handle = mountBulkEditBar(input);
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);
  useEffect(() => {
    handleRef.current?.update({
      ...props,
      onNotice: (message) => props.onNotice?.(message),
    });
  });
  return <div ref={hostRef} className="contents" />;
}

const mutateBasePropertiesMock = vi.fn();
const autocompleteTagsMock = vi.fn().mockResolvedValue({ ok: true, value: [] });

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    createEndpointTables: (transport: never) => ({
      ...original.createEndpointTables(transport),
      queries: {
        ...original.createEndpointTables(transport).queries,
      autocomplete_tags: (args: unknown) => autocompleteTagsMock(args),
      },
    }),
  };
});

vi.mock("../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/commands")>();
  return {
    ...original,
    mutateBaseProperties: (args: unknown) => mutateBasePropertiesMock(args),
  };
});

const elementProto = HTMLElement.prototype as unknown as Record<
  string,
  unknown
>;
elementProto.setPointerCapture ??= () => undefined;
elementProto.releasePointerCapture ??= () => undefined;
elementProto.hasPointerCapture ??= () => false;
elementProto.scrollIntoView ??= () => undefined;

afterEach(() => {
  cleanup();
});

const COLUMNS: BaseColumn[] = [
  { id: "file.name", name: "File", kind: "text", editable: false },
  { id: "status", name: "Status", kind: "text", editable: true },
  { id: "priority", name: "Priority", kind: "text", editable: true },
  { id: "due", name: "Due", kind: "date", editable: true },
  { id: "tags", name: "Tags", kind: "list", editable: true },
];

const FILE_KEY = "notes/plan.md";
const TASK_KEY = "notes/plan.md#5";
const TASK2_KEY = "notes/plan.md#7";

function makeRows(): BaseRow[] {
  return [
    {
      path: "notes/plan.md",
      cells: {
        status: { type: "text", value: "blocked" },
        due: { type: "date", value: "2026-01-10" },
        tags: {
          type: "list",
          items: [
            { type: "text", value: "work" },
            { type: "text", value: "urgent" },
          ],
        },
      },
      group: null,
      is_folder: false,
    },
    {
      path: "notes/plan.md",
      row_id: TASK_KEY,
      cells: {
        description: { type: "text", value: "Write the spec" },
        status: { type: "text", value: "todo" },
        due: { type: "date", value: "2026-01-12" },
      },
      group: null,
      is_folder: false,
    },
    {
      path: "notes/plan.md",
      row_id: TASK2_KEY,
      cells: {
        description: { type: "text", value: "Spike the spike" },
        status: { type: "text", value: "todo" },
        tags: { type: "list", items: [{ type: "text", value: "home" }] },
      },
      group: null,
      is_folder: false,
    },
  ];
}

interface Harness {
  applyCalls: PropertyApplyRequest[];
  notices: string[];
  cleared: number;
}

function appliedKeysFor(args: PropertyApplyRequest): string[] {
  return "edits" in args
    ? args.edits.map((entry) => entry.rowKey)
    : [...args.rowKeys];
}

function renderBar(
  applyImpl: (args: PropertyApplyRequest) => Promise<PropertyApplyResult>,
  selectedRowKeys: readonly string[] = [FILE_KEY, TASK_KEY],
  rows: BaseRow[] = makeRows(),
) {
  const harness: Harness = { applyCalls: [], notices: [], cleared: 0 };
  installViewServices({
    endpoints: createEndpointTables({} as never),
  } as unknown as ViewServices);
  render(
    <BulkEditBar
      selectedRowKeys={selectedRowKeys}
      rows={rows}
      columns={COLUMNS}
      apply={async (args) => {
        harness.applyCalls.push(args);
        return applyImpl(args);
      }}
      optionsFor={(request) => deriveValueOptions({ ...request, rows })}
      onClearSelection={() => {
        harness.cleared += 1;
      }}
      onNotice={(message) => {
        if (message) harness.notices.push(message);
      }}
    />,
  );
  return harness;
}

async function pickOption(
  triggerLabel: string,
  optionName: string,
): Promise<void> {
  const trigger = screen.getByRole("combobox", { name: triggerLabel });
  fireEvent.mouseDown(trigger);
  fireEvent.click(trigger);
  const option = await screen.findByRole("option", { name: optionName });
  fireEvent.pointerMove(option);
  fireEvent.mouseMove(option);
  fireEvent.pointerDown(option);
  fireEvent.mouseDown(option);
  fireEvent.pointerUp(option);
  fireEvent.mouseUp(option);
  fireEvent.click(option);
}

describe("BulkEditBar mark done", () => {
  it("marks mixed file and task rows done in one apply and clears the selection on full success", async () => {
    const harness = renderBar(async () => ({
      applied: [FILE_KEY, TASK_KEY],
      rejected: [],
    }));

    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(harness.applyCalls[0]).toEqual({
      propertyId: "status",
      rowKeys: [FILE_KEY, TASK_KEY],
      edit: { kind: "set", value: { type: "text", value: "done" } },
    });
    await waitFor(() => expect(harness.cleared).toBe(1));
    expect(harness.notices).toHaveLength(1);
    expect(harness.notices[0]).toContain("Applied to 2");
  });

  it("keeps the selection and reports the refused row when one row is refused", async () => {
    const harness = renderBar(async () => ({
      applied: [FILE_KEY],
      rejected: [
        { rowKey: TASK_KEY, code: "staleRow", message: "stale task line" },
      ],
    }));

    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(await screen.findByText(/stale task line/)).toBeInTheDocument();
    expect(screen.getByLabelText("Bulk edit result").textContent).toContain("1 of 2");
    expect(harness.cleared).toBe(0);
    expect(harness.notices[0]).toContain("1 skipped");
    expect(harness.notices[0]).toContain("(stale row)");
  });
});

describe("BulkEditBar typed operations", () => {
  it("sets status from the closed value options for a task selection", async () => {
    const harness = renderBar(
      async (args) => ({ applied: appliedKeysFor(args), rejected: [] }),
      [TASK_KEY],
    );

    await pickOption("Bulk edit value", "in_progress");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(harness.applyCalls[0]).toEqual({
      propertyId: "status",
      rowKeys: [TASK_KEY],
      edit: { kind: "set", value: { type: "text", value: "in_progress" } },
    });
  });

  it("adds a tag with suggestions from the shared value options", async () => {
    const harness = renderBar(
      async (args) => ({ applied: appliedKeysFor(args), rejected: [] }),
      [FILE_KEY],
    );

    await pickOption("Bulk edit property", "Tags");
    await pickOption("Bulk edit operation", "Add item");
    fireEvent.click(screen.getByRole("combobox", { name: "Bulk edit value" }));
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Bulk edit value" }), { key: "ArrowDown" });
    await waitFor(() => {
      const optionTexts = screen
        .queryAllByRole("option")
        .map((option) => (option.textContent ?? "").trim());
      expect(optionTexts).toContain("home");
    });

    fireEvent.change(screen.getByRole("combobox", { name: "Bulk edit value" }), {
      target: { value: "review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(harness.applyCalls[0]).toEqual({
      propertyId: "tags",
      rowKeys: [FILE_KEY],
      edit: { kind: "add", value: { type: "text", value: "review" } },
    });
  });

  it("suggests vault-wide tags ahead of visible-row values in the bulk tag input", async () => {
    autocompleteTagsMock.mockResolvedValue({ ok: true, value: ["#vault-only", "home"] });
    renderBar(
      async (args) => ({ applied: appliedKeysFor(args), rejected: [] }),
      [FILE_KEY],
    );

    await pickOption("Bulk edit property", "Tags");
    await pickOption("Bulk edit operation", "Add item");
    fireEvent.change(screen.getByRole("combobox", { name: "Bulk edit value" }), {
      target: { value: "va" },
    });

    await waitFor(() => {
      const optionTexts = screen
        .queryAllByRole("option")
        .map((option) => (option.textContent ?? "").trim());
      expect(optionTexts[0]).toBe("vault-only");
    });
    expect(autocompleteTagsMock).toHaveBeenCalledWith({ prefix: "va" });
  });

  it("shifts due dates per row in one apply and skips rows without a due date", async () => {
    const harness = renderBar(
      async (args) => ({ applied: appliedKeysFor(args), rejected: [] }),
      [FILE_KEY, TASK_KEY, TASK2_KEY],
    );

    await pickOption("Bulk edit property", "Due");
    await pickOption("Bulk edit operation", "Shift due date");
    fireEvent.change(screen.getByLabelText("Bulk edit days"), {
      target: { value: "7" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(harness.applyCalls[0]).toEqual({
      propertyId: "due",
      edits: [
        {
          rowKey: FILE_KEY,
          edit: { kind: "set", value: { type: "date", value: "2026-01-17" } },
        },
        {
          rowKey: TASK_KEY,
          edit: { kind: "set", value: { type: "date", value: "2026-01-19" } },
        },
      ],
    });
    expect(
      (await screen.findAllByText(/no due date to shift/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getByLabelText("Bulk edit result").textContent).toContain("2 of 3");
    expect(harness.cleared).toBe(0);
    expect(harness.notices[0]).toContain("1 skipped");
  });

  it("clears the property on every selected row", async () => {
    const harness = renderBar(
      async (args) => ({ applied: appliedKeysFor(args), rejected: [] }),
      [FILE_KEY],
    );

    await pickOption("Bulk edit operation", "Clear");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(harness.applyCalls).toHaveLength(1));
    expect(harness.applyCalls[0]).toEqual({
      propertyId: "status",
      rowKeys: [FILE_KEY],
      edit: { kind: "clear" },
    });
  });
});

describe("BulkEditBar undo integration", () => {
  it("reverts a mixed mark-done batch with one undo step", async () => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
    mutateBasePropertiesMock.mockReset();
    const rows = makeRows();
    const previousStatus = new Map<string, string>([
      [FILE_KEY, "blocked"],
      [TASK_KEY, "todo"],
    ]);
    mutateBasePropertiesMock.mockImplementation(
      async ({ mutations }: { mutations: NotePropertyMutation[] }) => ({
        applied: mutations.length,
        undoEntries: mutations.map((mutation): PropertyUndoPayload => ({
          path: mutation.path,
          rowId: mutation.rowId ?? undefined,
          expectedLine: mutation.expectedLine ?? undefined,
          key: mutation.property,
          previousValue: {
            type: "text",
            value: previousStatus.get(mutation.rowId ?? mutation.path) ?? "",
          },
          newValue: mutation.op.op === "set" ? mutation.op.value : null,
        })),
        bodyTagsReadOnly: [],
        skipped: [],
      }),
    );

    function UndoHarness() {
      const [snapshot, setSnapshot] = useState(rows);
      const editor = usePropertyEditor({
        rows: snapshot,
        onRefresh: async () => {
          setSnapshot((current) =>
            current.map((row) =>
              row.cells.status?.type === "text"
                ? {
                    ...row,
                    cells: {
                      ...row.cells,
                      status: { type: "text" as const, value: "done" },
                    },
                  }
                : row,
            ),
          );
        },
      });
      return (
        <>
          <BulkEditBar
            selectedRowKeys={[FILE_KEY, TASK_KEY]}
            rows={snapshot}
            columns={COLUMNS}
            apply={editor.apply}
            optionsFor={editor.options}
            onClearSelection={() => undefined}
          />
          <Button type="button" onClick={() => void editor.undo()}>
            Undo bulk
          </Button>
          <span>{editor.canUndo ? "can-undo" : "no-undo"}</span>
        </>
      );
    }

    render(<UndoHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(1),
    );
    const firstCall = mutateBasePropertiesMock.mock.calls[0]?.[0] as {
      mutations: NotePropertyMutation[];
    };
    expect(firstCall.mutations).toEqual([
      {
        path: "notes/plan.md",
        rowId: FILE_KEY,
        expectedLine: undefined,
        property: "status",
        op: { op: "set", value: { type: "text", value: "done" } },
      },
      {
        path: "notes/plan.md",
        rowId: TASK_KEY,
        expectedLine: "Write the spec",
        property: "status",
        op: { op: "set", value: { type: "text", value: "done" } },
      },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Undo bulk" }));

    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(2),
    );
    const undoCall = mutateBasePropertiesMock.mock.calls[1]?.[0] as {
      mutations: NotePropertyMutation[];
    };
    expect(undoCall.mutations.map((mutation) => mutation.op)).toEqual([
      { op: "set", value: { type: "text", value: "todo" } },
      { op: "set", value: { type: "text", value: "blocked" } },
    ]);
    expect(screen.getByText("no-undo")).toBeInTheDocument();
  });

  it("renders the skip report in one call and undoes only the applied row", async () => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
    mutateBasePropertiesMock.mockReset();
    const rows = makeRows();
    mutateBasePropertiesMock.mockImplementation(
      async ({ mutations }: { mutations: NotePropertyMutation[] }) => {
        const appliedMutations = mutations.filter(
          (mutation) => mutation.rowId === FILE_KEY,
        );
        return {
          applied: appliedMutations.length,
          undoEntries: appliedMutations.map(
            (mutation): PropertyUndoPayload => ({
              path: mutation.path,
              rowId: mutation.rowId ?? undefined,
              expectedLine: mutation.expectedLine ?? undefined,
              key: mutation.property,
              previousValue: { type: "text", value: "blocked" },
              newValue: { type: "text", value: "done" },
            }),
          ),
          bodyTagsReadOnly: [],
          skipped: mutations
            .filter((mutation) => mutation.rowId !== FILE_KEY)
            .map((mutation) => ({
              path: mutation.path,
              rowId: mutation.rowId ?? mutation.path,
              property: mutation.property,
              code: "staleRow" as const,
              message: "stale task line",
            })),
        };
      },
    );

    function PartialHarness() {
      const [snapshot, setSnapshot] = useState(rows);
      const editor = usePropertyEditor({
        rows: snapshot,
        onRefresh: async () => {
          setSnapshot((current) =>
            current.map((row) =>
              !row.row_id && row.cells.status?.type === "text"
                ? {
                    ...row,
                    cells: {
                      ...row.cells,
                      status: { type: "text" as const, value: "done" },
                    },
                  }
                : row,
            ),
          );
        },
      });
      return (
        <>
          <BulkEditBar
            selectedRowKeys={[FILE_KEY, TASK_KEY]}
            rows={snapshot}
            columns={COLUMNS}
            apply={editor.apply}
            optionsFor={editor.options}
            onClearSelection={() => undefined}
          />
          <Button type="button" onClick={() => void editor.undo()}>
            Undo bulk
          </Button>
          <span>{editor.canUndo ? "can-undo" : "no-undo"}</span>
        </>
      );
    }

    render(<PartialHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));

    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(1),
    );
    const statusText = screen.getByLabelText("Bulk edit result").textContent ?? "";
    expect(statusText).toContain("1 of 2");
    expect(statusText).toContain("(stale row)");
    expect(statusText).toContain("stale task line");
    expect(screen.getByText("can-undo")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo bulk" }));
    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(2),
    );
    const undoCall = mutateBasePropertiesMock.mock.calls[1]?.[0] as {
      mutations: NotePropertyMutation[];
    };
    expect(undoCall.mutations).toHaveLength(1);
    expect(undoCall.mutations[0]?.rowId).toBe(FILE_KEY);
    expect(undoCall.mutations[0]?.op).toEqual({
      op: "set",
      value: { type: "text", value: "blocked" },
    });
    expect(screen.getByText("no-undo")).toBeInTheDocument();
  });

  it("shifts multiple due dates in one transport call as one undo step", async () => {
    installViewServices({
      endpoints: createEndpointTables({} as never),
      getOpenTabPaths: () => new Set<string>(),
      flushNoteIfDirty: vi.fn().mockResolvedValue(undefined),
      reloadNote: vi.fn(),
      emitLifecycleEvent: vi.fn(),
    } as unknown as ViewServices);
    mutateBasePropertiesMock.mockReset();
    const rows = makeRows();
    const previousDue = new Map<string, string>([
      [FILE_KEY, "2026-01-10"],
      [TASK_KEY, "2026-01-12"],
    ]);
    mutateBasePropertiesMock.mockImplementation(
      async ({ mutations }: { mutations: NotePropertyMutation[] }) => ({
        applied: mutations.length,
        undoEntries: mutations.map((mutation): PropertyUndoPayload => ({
          path: mutation.path,
          rowId: mutation.rowId ?? undefined,
          expectedLine: mutation.expectedLine ?? undefined,
          key: mutation.property,
          previousValue: {
            type: "date",
            value: previousDue.get(mutation.rowId ?? mutation.path) ?? "",
          },
          newValue: mutation.op.op === "set" ? mutation.op.value : null,
        })),
        bodyTagsReadOnly: [],
        skipped: [],
      }),
    );

    function ShiftHarness() {
      const [snapshot, setSnapshot] = useState(rows);
      const editor = usePropertyEditor({
        rows: snapshot,
        onRefresh: async () => {
          setSnapshot((current) =>
            current.map((row) => {
              const key = row.row_id ?? row.path;
              if (key === FILE_KEY) {
                return {
                  ...row,
                  cells: {
                    ...row.cells,
                    due: { type: "date" as const, value: "2026-01-17" },
                  },
                };
              }
              if (key === TASK_KEY) {
                return {
                  ...row,
                  cells: {
                    ...row.cells,
                    due: { type: "date" as const, value: "2026-01-19" },
                  },
                };
              }
              return row;
            }),
          );
        },
      });
      return (
        <>
          <BulkEditBar
            selectedRowKeys={[FILE_KEY, TASK_KEY]}
            rows={snapshot}
            columns={COLUMNS}
            apply={editor.apply}
            optionsFor={editor.options}
            onClearSelection={() => undefined}
          />
          <Button type="button" onClick={() => void editor.undo()}>
            Undo bulk
          </Button>
          <span>{editor.canUndo ? "can-undo" : "no-undo"}</span>
        </>
      );
    }

    render(<ShiftHarness />);
    await pickOption("Bulk edit property", "Due");
    await pickOption("Bulk edit operation", "Shift due date");
    fireEvent.change(screen.getByLabelText("Bulk edit days"), {
      target: { value: "7" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(1),
    );
    const shiftCall = mutateBasePropertiesMock.mock.calls[0]?.[0] as {
      mutations: NotePropertyMutation[];
    };
    expect(shiftCall.mutations).toEqual([
      {
        path: "notes/plan.md",
        rowId: FILE_KEY,
        expectedLine: undefined,
        property: "due",
        op: { op: "set", value: { type: "date", value: "2026-01-17" } },
      },
      {
        path: "notes/plan.md",
        rowId: TASK_KEY,
        expectedLine: "Write the spec",
        property: "due",
        op: { op: "set", value: { type: "date", value: "2026-01-19" } },
      },
    ]);
    expect(screen.getByText("can-undo")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo bulk" }));
    await waitFor(() =>
      expect(mutateBasePropertiesMock.mock.calls).toHaveLength(2),
    );
    const undoCall = mutateBasePropertiesMock.mock.calls[1]?.[0] as {
      mutations: NotePropertyMutation[];
    };
    expect(undoCall.mutations.map((mutation) => mutation.op)).toEqual([
      { op: "set", value: { type: "date", value: "2026-01-12" } },
      { op: "set", value: { type: "date", value: "2026-01-10" } },
    ]);
    expect(screen.getByText("no-undo")).toBeInTheDocument();
  });
});
