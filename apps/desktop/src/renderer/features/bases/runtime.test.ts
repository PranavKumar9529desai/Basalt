import { describe, expect, it, vi } from "vitest";
import type { BaseResult, ExtendedBaseConfigPatch } from "./types";
import {
  activateBasesRuntime,
  basesRuntimeDescriptor,
  createBasesFeatureState,
  installBasesFeatureState,
} from "./runtime";
import { getBasesFeatureState } from "./lib/basesFeatureState";

function resultFixture(): BaseResult {
  return {
    view: "All",
    properties: [
      {
        id: "title",
        label: "Title",
        kind: "text",
        group: "file",
        icon: "file",
        editable: true,
        identity: true,
        origin: "builtin",
      },
    ],
    columns: [
      { id: "title", name: "Title", kind: "text", editable: true },
      { id: "status", name: "Status", kind: "text", editable: true },
    ],
    rows: [
      {
        path: "a.md",
        row_id: "a.md",
        group: "open",
        cells: { title: { type: "text", value: "Alpha" } },
      },
      {
        path: "b.md",
        row_id: "b.md#2",
        group: "done",
        cells: { title: { type: "text", value: "Beta" } },
      },
    ],
    groups: [
      { id: "open", label: "Open", count: 1, key: { type: "text", value: "open" } },
      { id: "done", label: "Done", count: 1, key: { type: "text", value: "done" } },
    ],
    global_filters: { and: ['status == "active"'] },
  } as unknown as BaseResult;
}

describe("bases runtime activation", () => {
  it("exposes descriptor metadata and a pure controller", () => {
    expect(basesRuntimeDescriptor).toMatchObject({ id: "bases", name: "bases" });
    expect(basesRuntimeDescriptor.activate).toBe(activateBasesRuntime);
    const runtime = activateBasesRuntime();
    expect(runtime.id).toBe("bases");
    expect(runtime.getResult()).toBeNull();
    expect(runtime.getFilter()).toMatchObject({ kind: "group", items: [] });
    runtime.dispose();
  });

  it("parses, serializes, validates, and queries filters", () => {
    const runtime = activateBasesRuntime();
    const filter = runtime.parseFilter({
      and: ['status != "done"', { or: ['file.hasTag("work")', "custom(1)"] }],
    });
    expect(runtime.validateExpression("a == 1")).toBeNull();
    expect(runtime.validateExpression("(a == 1")).toBe("Unbalanced parentheses");
    expect(runtime.serializeFilter(filter)).toEqual({
      and: ['status != "done"', { or: ['file.hasTag("work")', "custom(1)"] }],
    });
    expect(
      runtime.controller.compileFilterRule("file.path", "hasTag", "work"),
    ).toBe('file.hasTag("work")');
    runtime.dispose();
  });

  it("computes result metadata, visual segments, columns, rows, and cells", () => {
    const runtime = activateBasesRuntime({ result: resultFixture(), view: "All" });
    expect(runtime.controller.availableProperties()).toEqual(["title"]);
    expect(runtime.controller.formatPropertyLabel("title")).toBe("Title");
    expect(runtime.controller.orderedColumns(["status", "title"]).map((c) => c.id)).toEqual([
      "status",
      "title",
    ]);
    expect(runtime.controller.visualCount()).toBe(4);
    expect(runtime.controller.visualSlotAt(0)).toMatchObject({ kind: "header" });
    expect(runtime.controller.visualSlotAt(1)).toEqual({
      kind: "row",
      flatIndex: 0,
      segmentIndex: 0,
    });
    expect(runtime.controller.flatToVisualIndex(1)).toBe(3);
    expect(runtime.controller.rowKey({ path: "b.md", row_id: "b.md#2" })).toBe("b.md#2");
    expect(runtime.controller.pathFromRowId("b.md#2")).toBe("b.md");
    expect(runtime.controller.lineFromRowId({ path: "b.md", row_id: "b.md#2" })).toBe(2);
    expect(runtime.controller.formatCellValue({ type: "number", value: 4 })).toBe("4");
    expect(runtime.controller.buildRowIndex().get("a.md")).toBe(0);
    runtime.dispose();
  });

  it("patches through the injected port and fences stale/disposed updates", async () => {
    let resolvePatch: ((value: unknown) => void) | undefined;
    const patchBase = vi.fn(
      (_path: string, _view: string | undefined, _patch: ExtendedBaseConfigPatch) =>
        new Promise<unknown>((resolve) => {
          resolvePatch = resolve;
        }),
    );
    const runtime = activateBasesRuntime({
      view: "All",
      patchPort: { patchBase },
    });
    const pending = runtime.patch("a.base", { limit: 10 });
    expect(patchBase).toHaveBeenCalledWith("a.base", "All", { limit: 10 }, undefined);

    resolvePatch?.({ rev: "r2" });
    await expect(pending).resolves.toEqual({ rev: "r2" });

    runtime.reset();
    expect(runtime.getResult()).toBeNull();
    expect(runtime.getView()).toBeUndefined();
    runtime.dispose();
    await expect(runtime.patch("a.base", { limit: 5 })).resolves.toBeUndefined();
    expect(patchBase).toHaveBeenCalledTimes(1);
  });

  it("resets/disposes owned host, click, and warning state across runtime install", () => {
    const oldState = createBasesFeatureState();
    oldState.host = { endpoints: () => ({}) as never };
    oldState.pendingClick = { tabId: "tab-1", mode: undefined };
    oldState.vaultTagLookupWarned = true;
    installBasesFeatureState(oldState);
    expect(getBasesFeatureState()).toBe(oldState);

    oldState.reset();
    expect(oldState.host).not.toBeNull();
    expect(oldState.pendingClick).toBeNull();
    expect(oldState.vaultTagLookupWarned).toBe(false);

    oldState.pendingClick = { tabId: "tab-2", mode: undefined };
    oldState.vaultTagLookupWarned = true;
    oldState.dispose();
    expect(oldState.host).toBeNull();
    expect(oldState.pendingClick).toBeNull();
    expect(oldState.vaultTagLookupWarned).toBe(false);

    installBasesFeatureState(null);
    expect(getBasesFeatureState()).toBeNull();
    const nextState = createBasesFeatureState();
    installBasesFeatureState(nextState);
    expect(getBasesFeatureState()).toBe(nextState);
    expect(nextState.host).toBeNull();
    expect(nextState.pendingClick).toBeNull();
    installBasesFeatureState(null);
    installBasesFeatureState(createBasesFeatureState());
  });
});
