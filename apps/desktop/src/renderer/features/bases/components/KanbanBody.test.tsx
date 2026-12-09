import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult, BaseRow } from "../types";
import { KanbanBody } from "./KanbanBody";

const columns = [
  { id: "file.name", name: "File name", kind: "text" },
] as unknown as BaseResult["columns"];

const rows = [
  {
    path: "notes/a.md",
    row_id: "notes/a.md#2",
    group: "string:todo",
    cells: { "file.name": { type: "text", value: "Two" } },
  },
  {
    path: "notes/a.md",
    row_id: "notes/a.md#1",
    group: "string:done",
    cells: { "file.name": { type: "text", value: "One" } },
  },
] as unknown as BaseRow[];

const result = {
  groups: [
    { id: "string:todo", label: "todo", key: { type: "text", value: "todo" } },
    { id: "string:done", label: "done", key: { type: "text", value: "done" } },
  ],
} as unknown as BaseResult;

describe("KanbanBody drag-to-group", () => {
  beforeEach(() => {
    installViewServices({
      openNote: vi.fn(),
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
  });

  it("drops a task card onto another column by row id, not parent path", () => {
    const onDropToGroup = vi.fn();
    render(
      <KanbanBody
        result={result}
        visibleRows={rows}
        columns={columns}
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

    fireEvent.dragStart(screen.getByText("Two"), { dataTransfer });
    const target = document.querySelector('[data-kanban-column="string:done"]')!;
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    expect(onDropToGroup).toHaveBeenCalledWith("notes/a.md#2", "done");
  });
});
