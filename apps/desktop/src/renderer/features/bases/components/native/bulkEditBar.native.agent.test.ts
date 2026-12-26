// @vitest-environment jsdom
/**
 * Native Bases bulk edit bar (T39 / #638): agent parity, batch apply/report,
 * selection clear, and disposal.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { deriveValueOptions } from "../../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../../types";
import { mountBulkEditBar } from "./bulkEditBar";

const COLUMNS: BaseColumn[] = [
  { id: "file.name", name: "File", kind: "text", editable: false },
  { id: "status", name: "Status", kind: "text", editable: true },
];

const ROWS: BaseRow[] = [
  {
    path: "notes/a.md",
    cells: { status: { type: "text", value: "todo" } },
    group: null,
  },
];

describe("native Bases bulk edit bar", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("applies mark-done through the native button and clears on success", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    let applied: unknown = null;
    let cleared = false;
    let notice = "";
    const handle = mountBulkEditBar({
      selectedRowKeys: ["notes/a.md"],
      rows: ROWS,
      columns: COLUMNS,
      apply: async (args) => {
        applied = args;
        return { applied: ["notes/a.md"], rejected: [] };
      },
      optionsFor: (request) =>
        deriveValueOptions({ ...request, rows: ROWS }),
      onClearSelection: () => {
        cleared = true;
      },
      onNotice: (message) => {
        notice = message ?? "";
      },
    });
    container.appendChild(handle.element);
    await Promise.resolve();

    const snapshot = agent.snapshot();
    const markDone = snapshot.find(
      (entry) =>
        entry.component === "button" && entry.label === "Mark done",
    );
    expect(markDone).toBeDefined();
    const result = await agent.act({
      steps: [{ ref: markDone!.ref, action: "press" }],
    });
    expect(result.ok).toBe(true);
    expect(applied).toEqual({
      propertyId: "status",
      rowKeys: ["notes/a.md"],
      edit: { kind: "set", value: { type: "text", value: "done" } },
    });
    expect(cleared).toBe(true);
    expect(notice).toBe("");
    const resultOutput = container.querySelector<HTMLOutputElement>(
      'output[aria-label="Bulk edit result"]',
    );
    expect(resultOutput?.hidden).toBe(true);
    expect(resultOutput?.textContent).toBe("");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });
});
