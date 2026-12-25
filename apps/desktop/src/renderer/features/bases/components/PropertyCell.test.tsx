import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseColumn, BaseRow } from "../types";
import {
  mountPropertyCell,
  type MountPropertyCellOptions,
} from "./native/propertyCell";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";

const autocompleteTagsMock = vi.fn();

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

let cleanups: Array<() => void> = [];

afterEach(() => {
  for (const dispose of cleanups) dispose();
  cleanups = [];
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  installViewServices({
    endpoints: createEndpointTables({} as never),
  } as unknown as ViewServices);
  autocompleteTagsMock.mockReset();
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.hasPointerCapture ??= () => false;
  proto.scrollIntoView ??= () => undefined;
});

const DUE_COLUMN: BaseColumn = { id: "due", name: "Due", kind: "date", editable: true };
const TAGS_COLUMN: BaseColumn = { id: "file.tags", name: "Tags", kind: "list", editable: true };

function mountCell(
  column: BaseColumn,
  row: Pick<BaseRow, "cells">,
  props: {
    valueOptions?: MountPropertyCellOptions["valueOptions"];
    onTabMove?: MountPropertyCellOptions["onTabMove"];
    editing?: boolean;
    container?: HTMLElement;
  } = {},
) {
  const onMutate = vi.fn().mockResolvedValue(undefined);
  const onCancelEdit = vi.fn();
  const container = props.container ?? document.createElement("div");
  if (!props.container) document.body.appendChild(container);
  const handle = mountPropertyCell({
    value: row.cells[column.id],
    column,
    rowPath: "notes/task.md",
    editing: props.editing ?? true,
    editable: true,
    onMutate,
    onCancelEdit,
    valueOptions: props.valueOptions,
    onTabMove: props.onTabMove,
    container: props.container,
  });
  container.appendChild(handle.element);
  if (!props.container) {
    cleanups.push(() => {
      handle.destroy();
      container.remove();
    });
  }
  return { onMutate, onCancelEdit, handle, container };
}

function renderEditing(
  column: BaseColumn,
  row: Pick<BaseRow, "cells">,
  props: {
    valueOptions?: MountPropertyCellOptions["valueOptions"];
    onTabMove?: MountPropertyCellOptions["onTabMove"];
  } = {},
) {
  return mountCell(column, row, props);
}

describe("PropertyCell due-date presets", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
  });

  it("offers Today, Tomorrow, Next week and Clear presets for a task due cell", async () => {
    const { onMutate, onCancelEdit } = renderEditing(DUE_COLUMN, {
      cells: { due: { type: "date", value: "2026-01-10" } },
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));

    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "date", value: "2026-06-16" },
    });
    expect(onCancelEdit).toHaveBeenCalled();
  });

  it("computes Next week from the local calendar and clears through the clear op", async () => {
    const next = renderEditing(DUE_COLUMN, {
      cells: { due: { type: "date", value: "2026-01-10" } },
    });
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(next.onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "date", value: "2026-06-22" },
    });
    for (const dispose of cleanups.splice(0)) dispose();

    const cleared = renderEditing(DUE_COLUMN, {
      cells: { due: { type: "date", value: "2026-01-10" } },
    });
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(cleared.onMutate).toHaveBeenCalledWith({ op: "clear" });
  });

  it("still commits a typed native date input", async () => {
    const { onMutate } = renderEditing(DUE_COLUMN, {
      cells: { due: { type: "date", value: "2026-01-10" } },
    });
    const input = screen.getByLabelText("Edit Due");
    fireEvent.change(input, { target: { value: "2026-07-04" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "date", value: "2026-07-04" },
    });
  });

  it("offers no presets for a non-task date property", async () => {
    renderEditing(
      { id: "publish", name: "Publish", kind: "date", editable: true },
      { cells: { publish: { type: "date", value: "2026-01-10" } } },
    );
    expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
    expect(screen.getByLabelText("Edit Publish")).toBeInTheDocument();
  });
});

describe("PropertyCell vault tag suggestions", () => {
  it("merges vault tags ahead of visible-row values and excludes present items", async () => {
    autocompleteTagsMock.mockResolvedValue({ ok: true, value: ["vault-only", "work"] });
    renderEditing(
      TAGS_COLUMN,
      {
        cells: {
          "file.tags": {
            type: "list",
            items: [{ type: "text", value: "work" }],
          },
        },
      },
      {
        valueOptions: {
          editorKind: "list",
          freeText: true,
          values: [{ value: "home", label: "home" }],
        },
      },
    );

    await waitFor(() => {
      const values = screen
        .queryAllByRole("option")
        .map((option) => (option.textContent ?? "").trim());
      expect(values).toEqual(["vault-only", "home"]);
    });
    expect(autocompleteTagsMock).toHaveBeenCalled();
  });

  it("falls back to visible-row values when the vault lookup fails", async () => {
    autocompleteTagsMock.mockRejectedValue(new Error("host unavailable"));
    mountCell(
      TAGS_COLUMN,
      {
        cells: {
          "file.tags": {
            type: "list",
            items: [{ type: "text", value: "work" }],
          },
        },
      },
      {
        valueOptions: {
          editorKind: "list",
          freeText: true,
          values: [{ value: "home", label: "home" }],
        },
      },
    );

    await waitFor(() => {
      expect(autocompleteTagsMock).toHaveBeenCalled();
    });
    await waitFor(() => {
      const values = screen
        .queryAllByRole("option")
        .map((option) => (option.textContent ?? "").trim());
      expect(values).toEqual(["home"]);
    });
  });

  it("logs a failed vault tag lookup once and falls back to no suggestions", async () => {
    autocompleteTagsMock.mockRejectedValue(new Error("host unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      vi.resetModules();
      const { fetchVaultTagValues } = await import("../lib/valueOptions");
      await expect(fetchVaultTagValues("wo")).resolves.toEqual([]);
      await expect(fetchVaultTagValues("wo")).resolves.toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Vault tag lookup failed"),
        expect.any(Error),
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe("PropertyCell select Tab", () => {
  const STATUS_COLUMN: BaseColumn = { id: "status", name: "Status", kind: "text", editable: true };
  const selectOptions: MountPropertyCellOptions["valueOptions"] = {
    editorKind: "select",
    freeText: false,
    values: [
      { value: "todo", label: "todo" },
      { value: "done", label: "done" },
    ],
  };

  it("commits the current value and moves on Tab from the open popup", async () => {
    const onTabMove = vi.fn();
    const { onMutate } = renderEditing(
      STATUS_COLUMN,
      { cells: { status: { type: "text", value: "todo" } } },
      { valueOptions: selectOptions, onTabMove },
    );

    const option = await screen.findByRole("option", { name: "done" });
    fireEvent.keyDown(option, { key: "Tab" });

    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "text", value: "todo" },
    });
    expect(onTabMove).toHaveBeenCalledTimes(1);
    expect(onTabMove).toHaveBeenCalledWith(1);
  });

  it("commits the highlighted option on Tab from the open popup", async () => {
    const onTabMove = vi.fn();
    const { onMutate } = renderEditing(
      STATUS_COLUMN,
      { cells: { status: { type: "text", value: "todo" } } },
      { valueOptions: selectOptions, onTabMove },
    );

    const todo = await screen.findByRole("option", { name: "todo" });
    const done = screen.getByRole("option", { name: "done" });
    await waitFor(() => {
      expect(document.activeElement).toBe(todo);
    });
    fireEvent.keyDown(todo, { key: "ArrowDown" });
    await waitFor(() => {
      expect(document.activeElement).toBe(done);
    });
    fireEvent.keyDown(done, { key: "Tab" });

    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "text", value: "done" },
    });
    expect(onTabMove).toHaveBeenCalledTimes(1);
    expect(onTabMove).toHaveBeenCalledWith(1);
  });

  it("moves backwards on Shift+Tab from the open popup", async () => {
    const onTabMove = vi.fn();
    const { onMutate } = renderEditing(
      STATUS_COLUMN,
      { cells: { status: { type: "text", value: "todo" } } },
      { valueOptions: selectOptions, onTabMove },
    );

    const option = await screen.findByRole("option", { name: "done" });
    fireEvent.keyDown(option, { key: "Tab", shiftKey: true });

    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "text", value: "todo" },
    });
    expect(onTabMove).toHaveBeenCalledWith(-1);
  });

  it("commits a mouse-picked option without letting the click reach ancestors", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const rowClick = vi.fn();
    container.addEventListener("click", rowClick);
    const { onMutate } = mountCell(
      STATUS_COLUMN,
      { cells: { status: { type: "text", value: "todo" } } },
      { valueOptions: selectOptions, container },
    );

    const done = await screen.findByRole("option", { name: "done" });
    fireEvent.click(done);
    await waitFor(() => {
      expect(onMutate).toHaveBeenCalledWith({
        op: "set",
        value: { type: "text", value: "done" },
      });
    });
    expect(rowClick).not.toHaveBeenCalled();
  });
});
