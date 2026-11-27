import { describe, expect, it } from "vitest";
import type { QueryResult } from "../../src/block-widgets/query-types";
import { renderTaskQueryResult } from "../../src/block-widgets/task-query-html";
import { parseTaskQuery } from "../../src/block-widgets/task-query-parser";
import { renderDqlResult } from "../../src/block-widgets/dql-html";
import { codeCardSpec } from "../../src/block-widgets/code-card-widget";
import { dqlBlockSpec } from "../../src/block-widgets/dql-widget";
import { drawingBlockSpec } from "../../src/block-widgets/drawing-widget";
import { htmlBlockSpec } from "../../src/block-widgets/html-block";
import { taskQueryBlockSpec } from "../../src/block-widgets/task-query-widget";

const ROWS = 5_000;

function bigTaskResult(): QueryResult {
  const rows = Array.from({ length: ROWS }, (_, i) => [
    { type: "link" as const, name: `Note ${i}`, path: `docs/note-${i}.md` },
    { type: "text" as const, value: `Task ${i}` },
    { type: "text" as const, value: "todo" },
    { type: "text" as const, value: "none" },
    { type: "null" as const },
    { type: "null" as const },
    { type: "list" as const, items: [] },
    { type: "number" as const, value: i },
    { type: "text" as const, value: `docs/note-${i}.md` },
    { type: "number" as const, value: i },
    { type: "null" as const },
    { type: "null" as const },
    { type: "null" as const },
  ]);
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
    rows,
    total: ROWS,
  };
}

function bigDqlResult(): QueryResult {
  return {
    columns: [{ name: "File", type: "link" }],
    rows: Array.from({ length: ROWS }, (_, i) => [
      { type: "link" as const, name: `Note ${i}`, path: `docs/note-${i}.md` },
    ]),
    total: ROWS,
  };
}

const count = (html: string, needle: string): number =>
  html.split(needle).length - 1;

describe("query row window", () => {
  const parsed = parseTaskQuery("not done\nview list");

  it("caps interactive task rows at 100 while reporting the true total", () => {
    const html = renderTaskQueryResult(bigTaskResult(), parsed, {
      interactive: true,
      rowLimit: 100,
    });
    expect(count(html, '<li class="cm-task-item"')).toBe(100);
    expect(html).toContain(`${ROWS} tasks`);
    expect(html).toContain("data-tq-show-more");
  });

  it("renders every task row in document mode without a show-more control", () => {
    const html = renderTaskQueryResult(bigTaskResult(), parsed, {
      rowLimit: Infinity,
    });
    expect(count(html, '<li class="cm-task-item"')).toBe(ROWS);
    expect(html).not.toContain("data-tq-show-more");
  });

  it("caps interactive DQL rows at 100 and expands in document mode", () => {
    const windowed = renderDqlResult(bigDqlResult(), {
      interactive: true,
      rowLimit: 100,
    });
    expect(count(windowed, '<li class="cm-dql-list-item"')).toBe(100);
    expect(windowed).toContain("cm-dql-show-more");

    const full = renderDqlResult(bigDqlResult(), { rowLimit: Infinity });
    expect(count(full, '<li class="cm-dql-list-item"')).toBe(ROWS);
    expect(full).not.toContain("cm-dql-show-more");
  });

  it("declares positive height estimates for built-in block specs", () => {
    for (const spec of [
      codeCardSpec,
      dqlBlockSpec,
      drawingBlockSpec,
      htmlBlockSpec,
      taskQueryBlockSpec,
    ]) {
      expect(spec.height({} as never)).toBeGreaterThan(0);
    }
  });
});
