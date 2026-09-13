import { describe, expect, it } from "vitest";
import { explainParsedTaskQuery } from "../../src/block-widgets/task-query-explain";
import {
  isOwnedInstructionLine,
  rewriteTaskQueryBody,
  serializeDisplayLines,
} from "../../src/block-widgets/task-query-instructions";
import { parseTaskQuery } from "../../src/block-widgets/task-query-parser";
import { DEFAULT_TASK_DISPLAY } from "../../src/block-widgets/task-query-types";

const BODY = "not done\n# comment\nsort by due\nlimit 5\nhide priority\n";

describe("rewriteTaskQueryBody", () => {
  it("keeps filters/comments and drops owned lines when unset", () => {
    const next = rewriteTaskQueryBody(BODY, {
      sorts: [],
      group: null,
      limit: null,
      display: DEFAULT_TASK_DISPLAY,
    });
    expect(next).toBe("not done\n# comment\n");
  });

  it("appends new sort/group/limit/display lines after kept lines", () => {
    const next = rewriteTaskQueryBody(BODY, {
      sorts: [{ field: "priority", reverse: true }],
      group: "status",
      limit: 10,
      display: { ...DEFAULT_TASK_DISPLAY, hideDue: true },
    });
    expect(next).toBe(
      "not done\n# comment\nhide due date\nsort by priority reverse\ngroup by status\nlimit 10\n",
    );
  });

  it("is idempotent for the same edits", () => {
    const edits = {
      sorts: [{ field: "due", reverse: false }],
      limit: 5,
      display: { ...DEFAULT_TASK_DISPLAY, hidePriority: true },
    };
    const built = rewriteTaskQueryBody(BODY, edits);
    expect(rewriteTaskQueryBody(built, edits)).toBe(built);
  });

  it("round-trips a short-mode + hide due state through the parser", () => {
    const display = { ...DEFAULT_TASK_DISPLAY, shortMode: true, hideDue: true };
    const body = serializeDisplayLines(display).join("\n") + "\n";
    const parsed = parseTaskQuery(body);
    expect(parsed.display.shortMode).toBe(true);
    expect(parsed.display.hideDue).toBe(true);
    expect(parsed.display.hidePriority).toBe(true);
    expect(parsed.display.hideScheduled).toBe(true);
    expect(parsed.display.hideRecurrence).toBe(true);
    expect(parsed.display.hideTags).toBe(true);
  });

  it("round-trips full snapshot back to unchanged parse", () => {
    const built = rewriteTaskQueryBody(BODY, {
      sorts: [{ field: "due", reverse: false }],
      limit: 5,
      display: { ...DEFAULT_TASK_DISPLAY, hidePriority: true },
    });
    const parsed = parseTaskQuery(built);
    expect(parsed.query).toEqual({
      filters: [{ field: "status", op: "not_done", value: "" }],
      sorts: [{ field: "due", reverse: false }],
      groups: [],
      limit: 5,
    });
    expect(parsed.display.hidePriority).toBe(true);
    expect(parsed.display.hideDue).toBe(false);
  });

  it("round-trips table view and treats it as an owned instruction", () => {
    const parsed = parseTaskQuery("not done\nview table\n");
    expect(parsed.display.view).toBe("table");
    expect(isOwnedInstructionLine("view table")).toBe(true);

    const next = rewriteTaskQueryBody("not done\nview table\n", {
      view: "list",
    });
    expect(next).toBe("not done\nview list\n");
    expect(parseTaskQuery(next).display.view).toBe("list");
  });

  it("uses table view when no explicit view instruction is present", () => {
    expect(parseTaskQuery("not done").display.view).toBe("table");
    expect(parseTaskQuery("not done\nview list").display.view).toBe("list");
  });
});

  it("splits a combined one-liner so the toolbar limit replaces it", () => {
    const next = rewriteTaskQueryBody("not done limit 20\n", { limit: 10 });
    expect(next).toBe("not done\nlimit 10\n");
  });

  it("clearing the limit removes it from a combined one-liner", () => {
    const next = rewriteTaskQueryBody("tags include #work limit 20\n", {
      limit: null,
    });
    expect(next).toBe("tags include #work\n");
  });

  it("keeps an unknown combined line verbatim", () => {
    const next = rewriteTaskQueryBody("bogus line limit 20\n", { limit: 10 });
    expect(next).toBe("bogus line limit 20\nlimit 10\n");
  });

describe("isOwnedInstructionLine", () => {
  it.each([
    ["sort by due reverse", true],
    ["group by status", true],
    ["limit 10", true],
    ["hide due date", true],
    ["short mode", true],
    ["Full Mode", true],
    ["not done", false],
    ["# comment", false],
    ["show urgency", true],
  ])("%p → %p", (line, expected) => {
    expect(isOwnedInstructionLine(line)).toBe(expected);
  });
});

describe("explainParsedTaskQuery", () => {
  it("derives human lines from a parsed block", () => {
    const e = explainParsedTaskQuery(
      parseTaskQuery(
        "not done\npriority above medium\nsort by due reverse\nlimit 3\ngroup by status\nshort mode",
      ),
    );
    expect(e.filters).toEqual([
      "status is not done",
      "priority is above medium",
    ]);
    expect(e.sorts).toEqual(["sort by due reverse"]);
    expect(e.groups).toEqual(["group by status"]);
    expect(e.limit).toBe("limit 3");
    expect(e.display).toEqual(["short mode"]);
    expect(e.unsupported).toEqual([]);
  });

  it("flags unsupported instructions and default display", () => {
    const e = explainParsedTaskQuery(parseTaskQuery("bogus line"));
    expect(e.display).toEqual(["full mode (default)"]);
    expect(e.unsupported).toEqual(["bogus line"]);
    expect(e.filters).toEqual([]);
    expect(e.sorts).toEqual([]);
    expect(e.limit).toBeNull();
  });
});
