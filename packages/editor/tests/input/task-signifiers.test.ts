import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  cycleStatus,
  dateEmoji,
  parseTaskSignifiers,
  priorityEmoji,
  RECURRENCE_EMOJI,
  statusFromCheckboxChar,
  statusToCheckboxChar,
  TASK_STATUS_CYCLE,
} from "../../src/input/task-signifiers";
import { TASK_SIGNIFIER_SCHEMA } from "../../src/input/task-signifier-schema";

describe("parseTaskSignifiers", () => {
  it("parses a plain todo checkbox", () => {
    const r = parseTaskSignifiers("- [ ] Buy groceries");
    expect(r).not.toBeNull();
    expect(r!.status).toBe("todo");
    expect(r!.priority).toBe("none");
    expect(r!.tags).toEqual([]);
  });

  it("parses a done checkbox", () => {
    const r = parseTaskSignifiers("- [x] Buy groceries");
    expect(r!.status).toBe("done");
  });

  it("parses in-progress and on-hold checkboxes", () => {
    expect(parseTaskSignifiers("- [/] WIP")!.status).toBe("in_progress");
    expect(parseTaskSignifiers("- [?] Waiting")!.status).toBe("on_hold");
  });

  it("parses cancelled checkbox", () => {
    expect(parseTaskSignifiers("- [-] Skip")!.status).toBe("cancelled");
  });

  it("parses uppercase X as done", () => {
    expect(parseTaskSignifiers("- [X] Done")!.status).toBe("done");
  });

  it("parses priority signifiers", () => {
    expect(parseTaskSignifiers("- [ ] Fix bug 🔺")!.priority).toBe("highest");
    expect(parseTaskSignifiers("- [ ] Fix bug ⏫")!.priority).toBe("high");
    expect(parseTaskSignifiers("- [ ] Fix bug 🔼")!.priority).toBe("medium");
    expect(parseTaskSignifiers("- [ ] Fix bug 🔽")!.priority).toBe("low");
    expect(parseTaskSignifiers("- [ ] Fix bug ⏬")!.priority).toBe("lowest");
  });

  it("priority before description is still parsed", () => {
    expect(parseTaskSignifiers("- [ ] 🔺 Fix bug")!.priority).toBe("highest");
  });

  it("parses due date", () => {
    const r = parseTaskSignifiers("- [ ] Pay rent 📅 2024-01-07");
    expect(r!.due).toBe("2024-01-07");
  });

  it("parses all date signifiers", () => {
    const r = parseTaskSignifiers(
      "- [ ] Launch 🛫 2024-01-01 📅 2024-01-07 ⏳ 2024-01-05 ➕ 2024-01-01 ✅ 2024-01-07 ❌ 2024-01-06",
    );
    expect(r!.start).toBe("2024-01-01");
    expect(r!.due).toBe("2024-01-07");
    expect(r!.scheduled).toBe("2024-01-05");
    expect(r!.created).toBe("2024-01-01");
    expect(r!.doneDate).toBe("2024-01-07");
    expect(r!.cancelled).toBe("2024-01-06");
  });

  it("parses recurrence rule", () => {
    const r = parseTaskSignifiers("- [ ] Morning run 🔁 every week on Monday");
    expect(r!.recurrence).toBe("every week on Monday");
  });

  it("stops recurrence at the next signifier", () => {
    const r = parseTaskSignifiers("- [ ] Walk 🔁 every day 📅 2024-01-07");
    expect(r!.recurrence).toBe("every day");
    expect(r!.due).toBe("2024-01-07");
  });

  it("parses tags", () => {
    const r = parseTaskSignifiers("- [ ] Ship notes #work #urgent");
    expect(r!.tags).toEqual(["#work", "#urgent"]);
  });

  it("ignores hash inside words (not a tag)", () => {
    const r = parseTaskSignifiers("- [ ] Use C# for backend");
    expect(r!.tags).toEqual([]);
  });

  it("returns null for non-task lines", () => {
    expect(parseTaskSignifiers("- plain list item")).toBeNull();
    expect(parseTaskSignifiers("# Heading")).toBeNull();
    expect(parseTaskSignifiers("")).toBeNull();
  });

  it("parses indented/nested task lines", () => {
    const r = parseTaskSignifiers("  - [ ] Nested task 🔺");
    expect(r!.priority).toBe("highest");
    expect(r!.status).toBe("todo");
  });

  it("parses ordered-list tasks", () => {
    const r = parseTaskSignifiers("1. [ ] Ordered task");
    expect(r!.status).toBe("todo");
  });

  it("parses glued date signifiers (the serializer layout)", () => {
    const r = parseTaskSignifiers("- [ ] Ship 📅2024-01-07 ⏳2024-01-05");
    expect(r!.due).toBe("2024-01-07");
    expect(r!.scheduled).toBe("2024-01-05");
  });

  it("does not choke on emoji in the description", () => {
    const r = parseTaskSignifiers("- [ ] 🎉 Party planning 📅 2024-01-07");
    expect(r!.due).toBe("2024-01-07");
  });

  it("parses combined signifiers in any order", () => {
    const r = parseTaskSignifiers(
      "- [x] Completed task 🔁 every week 📅 2024-01-07 #done",
    );
    expect(r!.status).toBe("done");
    expect(r!.recurrence).toBe("every week");
    expect(r!.due).toBe("2024-01-07");
    expect(r!.tags).toEqual(["#done"]);
  });
});

describe("statusToCheckboxChar", () => {
  it("maps status names to checkbox characters", () => {
    expect(statusToCheckboxChar("todo")).toBe(" ");
    expect(statusToCheckboxChar("in_progress")).toBe("/");
    expect(statusToCheckboxChar("on_hold")).toBe("?");
    expect(statusToCheckboxChar("done")).toBe("x");
    expect(statusToCheckboxChar("cancelled")).toBe("-");
  });

  it("falls back to todo for unknown status", () => {
    expect(statusToCheckboxChar("bogus")).toBe(" ");
  });
});

describe("cycleStatus", () => {
  it("cycles through the default sequence", () => {
    expect(TASK_STATUS_CYCLE).toEqual(["todo", "in_progress", "done"]);
    expect(cycleStatus("todo")).toBe("in_progress");
    expect(cycleStatus("in_progress")).toBe("done");
    expect(cycleStatus("done")).toBe("todo");
  });

  it("starts from the beginning for unknown status", () => {
    expect(cycleStatus("canceled-misspelled")).toBe("todo");
  });

  it("returns a todo for a cancelled task (cycle wraps)", () => {
    expect(cycleStatus("cancelled")).toBe("todo");
  });
});

describe("generated task lines preserve untouched signifiers", () => {
  const generatedDate = fc
    .record({
      year: fc.integer({ min: 2020, max: 2030 }),
      month: fc.integer({ min: 1, max: 12 }),
      day: fc.integer({ min: 1, max: 28 }),
    })
    .map(
      ({ year, month, day }) =>
        year +
        "-" +
        String(month).padStart(2, "0") +
        "-" +
        String(day).padStart(2, "0"),
    );

  const generatedLine = fc.record({
    indent: fc.constantFrom("", "  ", "    "),
    statusChar: fc.constantFrom(
      ...TASK_SIGNIFIER_SCHEMA.statuses.flatMap((row) => row.chars),
    ),
    description: fc.array(
      fc.constantFrom("alpha", "beta", "gamma", "fix", "ship", "notes"),
      { minLength: 1, maxLength: 4 },
    ),
    priority: fc.option(
      fc.constantFrom(
        ...TASK_SIGNIFIER_SCHEMA.priorities.map((row) => row.name),
      ),
      { nil: undefined },
    ),
    due: fc.option(generatedDate, { nil: undefined }),
    scheduled: fc.option(generatedDate, { nil: undefined }),
    start: fc.option(generatedDate, { nil: undefined }),
    created: fc.option(generatedDate, { nil: undefined }),
    doneDate: fc.option(generatedDate, { nil: undefined }),
    cancelled: fc.option(generatedDate, { nil: undefined }),
    tags: fc.array(fc.constantFrom("work", "urgent", "home", "x1"), {
      maxLength: 3,
    }),
    recurrence: fc.option(
      fc.array(fc.constantFrom("every", "day", "week", "monday"), {
        minLength: 1,
        maxLength: 3,
      }),
      { nil: undefined },
    ),
    targetStatus: fc.constantFrom(
      ...TASK_SIGNIFIER_SCHEMA.statuses.map((row) => row.name),
    ),
  });

  interface GeneratedLine {
    indent: string;
    statusChar: string;
    description: string[];
    priority: string | undefined;
    due: string | undefined;
    scheduled: string | undefined;
    start: string | undefined;
    created: string | undefined;
    doneDate: string | undefined;
    cancelled: string | undefined;
    tags: string[];
    recurrence: string[] | undefined;
    targetStatus: string;
  }

  function buildLine(g: GeneratedLine): string {
    let line = g.indent + "- [" + g.statusChar + "] " + g.description.join(" ");
    if (g.priority !== undefined) {
      line += " " + priorityEmoji(g.priority);
    }
    for (const row of TASK_SIGNIFIER_SCHEMA.dates) {
      const value = g[row.field];
      if (value !== undefined) {
        line += " " + dateEmoji(row.field) + value;
      }
    }
    for (const tag of g.tags) {
      line += " #" + tag;
    }
    if (g.recurrence !== undefined) {
      line += " " + RECURRENCE_EMOJI + g.recurrence.join(" ");
    }
    return line;
  }

  function withStatus(
    line: string,
    fromChar: string,
    toStatus: string,
  ): string {
    return line.replace(
      "[" + fromChar + "]",
      "[" + statusToCheckboxChar(toStatus) + "]",
    );
  }

  it("parses every generated signifier", () => {
    fc.assert(
      fc.property(generatedLine, (g) => {
        const parsed = parseTaskSignifiers(buildLine(g));
        expect(parsed?.status).toBe(statusFromCheckboxChar(g.statusChar));
        expect(parsed?.priority).toBe(g.priority ?? "none");
        expect(parsed?.due).toBe(g.due);
        expect(parsed?.scheduled).toBe(g.scheduled);
        expect(parsed?.start).toBe(g.start);
        expect(parsed?.created).toBe(g.created);
        expect(parsed?.doneDate).toBe(g.doneDate);
        expect(parsed?.cancelled).toBe(g.cancelled);
        expect(parsed?.tags).toEqual(g.tags.map((tag) => "#" + tag));
        expect(parsed?.recurrence).toBe(g.recurrence?.join(" "));
      }),
      { seed: 349_001, numRuns: 100 },
    );
  });

  it("preserves every untouched signifier when the status is edited", () => {
    fc.assert(
      fc.property(generatedLine, (g) => {
        const line = buildLine(g);
        const before = parseTaskSignifiers(line);
        const edited = withStatus(line, g.statusChar, g.targetStatus);
        const after = parseTaskSignifiers(edited);
        expect(after?.status).toBe(g.targetStatus);
        expect(after?.priority).toBe(before?.priority);
        expect(after?.due).toBe(before?.due);
        expect(after?.scheduled).toBe(before?.scheduled);
        expect(after?.start).toBe(before?.start);
        expect(after?.created).toBe(before?.created);
        expect(after?.doneDate).toBe(before?.doneDate);
        expect(after?.cancelled).toBe(before?.cancelled);
        expect(after?.tags).toEqual(before?.tags);
        expect(after?.recurrence).toBe(before?.recurrence);
        expect(edited.slice(edited.indexOf("]"))).toBe(
          line.slice(line.indexOf("]")),
        );
      }),
      { seed: 349_002, numRuns: 100 },
    );
  });

  it("preserves signifiers when the status is cycled", () => {
    fc.assert(
      fc.property(generatedLine, (g) => {
        const line = buildLine(g);
        const before = parseTaskSignifiers(line);
        const next = cycleStatus(before?.status ?? "todo");
        const after = parseTaskSignifiers(withStatus(line, g.statusChar, next));
        expect(after?.status).toBe(next);
        expect(after?.priority).toBe(before?.priority);
        expect(after?.due).toBe(before?.due);
        expect(after?.scheduled).toBe(before?.scheduled);
        expect(after?.start).toBe(before?.start);
        expect(after?.created).toBe(before?.created);
        expect(after?.doneDate).toBe(before?.doneDate);
        expect(after?.cancelled).toBe(before?.cancelled);
        expect(after?.tags).toEqual(before?.tags);
        expect(after?.recurrence).toBe(before?.recurrence);
      }),
      { seed: 349_003, numRuns: 100 },
    );
  });
});

// Shrinking fixture (test notes, #349): the property below is false on
// purpose. Its first failing values shrink to the smallest counterexample,
// 3 -- the least integer that is not < 3. A real failure in the properties
// above shrinks the same way, so a seeded run reports the minimal case
// that reproduces it instead of the first large value that happened to fail.
describe("counterexample shrinking fixture", () => {
  it("shrinks a deliberately false law to its minimal counterexample", () => {
    const result = fc.check(
      fc.property(fc.integer({ min: 0, max: 100 }), (n) => n < 3),
      { seed: 349_349, numRuns: 100 },
    );
    expect(result.failed).toBe(true);
    expect(result.counterexample).toEqual([3]);
  });
});
