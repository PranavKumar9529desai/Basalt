import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import type { QueryResult } from "../../src/block-widgets/query-types";
import { renderTaskQueryResult } from "../../src/block-widgets/task-query-html";
import { bindTaskQueryInteractions } from "../../src/block-widgets/task-query-interactions";
import { parseTaskQuery } from "../../src/block-widgets/task-query-parser";
import { createEditorExtensions } from "../../src/editor";
import {
  ensureCompleteParse,
  forceCompleteParse,
} from "../_helpers/force-complete-parse";
import { parseTaskSignifiers } from "../../src/input/task-signifiers";
import { TASK_SIGNIFIER_SCHEMA } from "../../src/input/task-signifier-schema";
import { TASK_CHECKBOX_STYLE } from "../../src/styling/task-checkbox";

/** ADR-0040 §2.3 canonical medium-priority code point — independent of the schema. */
const MEDIUM_CODE_POINT = 0x1f53c;
/** One fixture line, asserted through the live list and the query table. */
const FIXTURE = `- [ ] Ship ${String.fromCodePoint(MEDIUM_CODE_POINT)} 📅2026-12-01`;

function codePoints(text: string | null | undefined): number[] {
  return [...(text ?? "")].map((char) => char.codePointAt(0)!);
}

function mountTaskLine(doc: string) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    extensions: createEditorExtensions({}),
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  return { view, parent };
}

/** The same task line as a native query row (status and priority names). */
function queryResultFor(line: string): QueryResult {
  const parsed = parseTaskSignifiers(line)!;
  return {
    columns: [
      { name: "File", type: "link" },
      { name: "Description", type: "text" },
      { name: "Status", type: "text" },
      { name: "Priority", type: "text" },
      { name: "Due", type: "date" },
      { name: "Scheduled", type: "date" },
      { name: "Tags", type: "list" },
      { name: "Urgency", type: "number" },
      { name: "Path", type: "text" },
      { name: "Line", type: "number" },
      { name: "Start", type: "date" },
      { name: "Created", type: "date" },
      { name: "Recurrence", type: "text" },
    ],
    rows: [
      [
        { type: "link", name: "Plan", path: "docs/plan.md" },
        { type: "text", value: "Ship" },
        { type: "text", value: parsed.status },
        { type: "text", value: parsed.priority },
        { type: "date", value: "2026-12-01" },
        { type: "null" },
        { type: "list", items: [] },
        { type: "number", value: 3 },
        { type: "text", value: "docs/plan.md" },
        { type: "number", value: 1 },
        { type: "null" },
        { type: "null" },
        { type: "null" },
      ],
    ],
    total: 1,
  };
}

function renderTable(line: string): HTMLElement {
  const html = renderTaskQueryResult(
    queryResultFor(line),
    parseTaskQuery("view table"),
    { interactive: true },
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.querySelector<HTMLElement>(".cm-task-table-row")!;
}

describe("one task line across every surface", () => {
  afterEach(() => document.body.replaceChildren());

  it("keys checkbox status styling on the schema's stable attribute", () => {
    const selectors = Object.keys(TASK_CHECKBOX_STYLE).filter((selector) =>
      selector.includes("[data-status="),
    );
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      const value = /\[data-status="([^"]+)"\]/.exec(selector)![1];
      expect(
        TASK_SIGNIFIER_SCHEMA.statuses.some((row) => row.style === value),
      ).toBe(true);
    }
  });

  it("renders the same priority glyph and status label in the live list and query table", () => {
    const live = mountTaskLine(FIXTURE);
    const badge = live.parent.querySelector<HTMLElement>(
      ".cm-task-priority-badge",
    );
    const liveInput = live.parent.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    )!;
    const liveBox = live.parent.querySelector<HTMLElement>(
      ".cm-task-checkbox",
    )!;

    const row = renderTable(FIXTURE);
    const priorityChip = row.querySelector<HTMLElement>(
      "[class*='cm-task-priority--']",
    );
    const tableCheckbox = row.querySelector<HTMLElement>(
      "button.cm-task-checkbox",
    );

    expect(codePoints(badge?.textContent)).toEqual([MEDIUM_CODE_POINT]);
    expect(codePoints(priorityChip?.textContent)).toEqual([MEDIUM_CODE_POINT]);
    expect(codePoints(priorityChip?.textContent)).toEqual(
      codePoints(badge?.textContent),
    );
    expect(tableCheckbox?.getAttribute("aria-label")).toBe(
      liveInput.getAttribute("aria-label"),
    );
    expect(tableCheckbox?.getAttribute("data-status")).toBe(liveBox.dataset.status);
    live.view.destroy();
  });

  it("writes the same checkbox character when toggled and keeps the labels in step", () => {
    const live = mountTaskLine(FIXTURE);
    live.parent
      .querySelector<HTMLInputElement>(".cm-task-checkbox-input")!
      .click();
    const toggled = live.view.state.doc.toString();
    // ADR-0040 §2.2 cycle: [ ] → [/] → [x].
    expect(toggled).toBe(
      `- [/] Ship ${String.fromCodePoint(MEDIUM_CODE_POINT)} 📅2026-12-01`,
    );

    const nextLive = mountTaskLine(toggled);
    const tableCheckbox = renderTable(toggled).querySelector<HTMLElement>(
      "button.cm-task-checkbox",
    );
    expect(tableCheckbox?.getAttribute("data-status")).toBe(
      nextLive.parent.querySelector<HTMLElement>(".cm-task-checkbox")!.dataset
        .status,
    );
    expect(tableCheckbox?.getAttribute("aria-label")).toBe(
      nextLive.parent
        .querySelector<HTMLInputElement>(".cm-task-checkbox-input")!
        .getAttribute("aria-label"),
    );
    live.view.destroy();
    nextLive.view.destroy();
  });

  it("uses the live list's status labels after toggling inside a query", async () => {
    const sourceLine = "- [?] Ship";
    const live = mountTaskLine(sourceLine);
    const liveInput = live.parent.querySelector<HTMLInputElement>(
      ".cm-task-checkbox-input",
    )!;
    const expectedAria = liveInput.getAttribute("aria-label");
    const expectedTitle = liveInput.title;
    const expectedStatus = live.parent.querySelector<HTMLElement>(
      ".cm-task-checkbox",
    )!.dataset.status;

    const parsed = parseTaskQuery("view table");
    const container = document.createElement("div");
    container.innerHTML = renderTaskQueryResult(
      queryResultFor(sourceLine),
      parsed,
      { interactive: true },
    );
    document.body.appendChild(container);
    const dispose = bindTaskQueryInteractions(
      container,
      { lineAt: () => ({ from: 0, to: 0 }), sliceString: () => "", edit: () => true },
      { from: 0, to: 0 },
      parsed,
      { onToggleTask: async () => "on_hold" },
    );

    const checkbox = container.querySelector<HTMLButtonElement>(
      "button.cm-task-checkbox",
    )!;
    checkbox.click();
    await vi.waitFor(() =>
      expect(checkbox.getAttribute("aria-label")).toBe(expectedAria),
    );
    expect(checkbox.title).toBe(expectedTitle);
    expect(checkbox.getAttribute("data-status")).toBe(expectedStatus);
    dispose();
    live.view.destroy();
  });
});
