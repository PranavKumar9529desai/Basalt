import fc from "fast-check";
import { describe, expect, it } from "vitest";

import * as schemaModule from "../../src/input/task-signifier-schema";
import {
  cycleStatus,
  dateEmoji,
  priorityEmoji,
  statusFromCheckboxChar,
  statusToCheckboxChar,
  TASK_CHECKBOX_TOKEN,
  TASK_MARKER_PATTERN,
  TASK_SIGNIFIER_SCHEMA,
  TASK_STATUS_CYCLE,
} from "../../src/input/task-signifier-schema";
import { parseTaskSignifiers } from "../../src/input/task-signifiers";
import { blockTypeOfLine } from "../../src/input/formatting-block";

describe("task signifier schema", () => {
  it("recognises every schema status through the generated checkbox pattern", () => {
    for (const row of TASK_SIGNIFIER_SCHEMA.statuses) {
      for (const char of row.chars) {
        expect(TASK_CHECKBOX_TOKEN.test(`[${char}]`)).toBe(true);
        expect(TASK_MARKER_PATTERN.test(`[${char}] next`)).toBe(true);
        expect(parseTaskSignifiers(`- [${char}] Task`)?.status).toBe(row.name);
      }
    }
  });

  it("classifies every schema status as a task line in block formatting", () => {
    for (const row of TASK_SIGNIFIER_SCHEMA.statuses) {
      for (const char of row.chars) {
        expect(blockTypeOfLine(`- [${char}] Task`)).toEqual({
          kind: "task-list",
        });
      }
    }
  });

  it("does not recognise a checkbox character outside the schema", () => {
    expect(TASK_CHECKBOX_TOKEN.test("[%]")).toBe(false);
    expect(TASK_MARKER_PATTERN.test("[%] Task")).toBe(false);
    expect(parseTaskSignifiers("- [%] Task")).toBeNull();
  });

  it("cycles to the status characters declared by the schema", () => {
    expect(TASK_STATUS_CYCLE).toEqual(["todo", "in_progress", "done"]);
    const written: string[] = [];
    let status = TASK_STATUS_CYCLE[0];
    for (let i = 0; i < TASK_STATUS_CYCLE.length; i++) {
      written.push(statusToCheckboxChar(status));
      status = cycleStatus(status);
    }
    expect(written).toEqual([" ", "/", "x"]);
  });

  it("maps every canonical priority to its ADR-0040 code point", () => {
    const canonical: Record<string, number> = {
      highest: 0x1f53a,
      high: 0x23eb,
      medium: 0x1f53c,
      low: 0x1f53d,
      lowest: 0x23ec,
    };
    for (const [name, codePoint] of Object.entries(canonical)) {
      const emoji = priorityEmoji(name);
      expect(emoji?.codePointAt(0)).toBe(codePoint);
      expect(parseTaskSignifiers(`- [ ] Task ${emoji}`)?.priority).toBe(name);
    }
  });

  it("recognises every date signifier declared by the schema", () => {
    for (const row of TASK_SIGNIFIER_SCHEMA.dates) {
      const parsed = parseTaskSignifiers(`- [ ] Task ${row.emoji}2024-01-07`);
      expect(parsed?.[row.field]).toBe("2024-01-07");
      expect(dateEmoji(row.field)).toBe(row.emoji);
    }
  });

  it("pins the schema's public surface", () => {
    expect(Object.keys(schemaModule).sort()).toEqual([
      "DUE_EMOJI",
      "RECURRENCE_EMOJI",
      "TASK_CHECKBOX_TOKEN",
      "TASK_MARKER_PATTERN",
      "TASK_SIGNIFIER_SCHEMA",
      "TASK_STATUS_CYCLE",
      "cycleStatus",
      "dateEmoji",
      "dateFieldForEmoji",
      "isSignifierEmoji",
      "priorityColor",
      "priorityEmoji",
      "priorityNameForEmoji",
      "priorityRowForName",
      "statusAriaLabel",
      "statusFromCheckboxChar",
      "statusRowForChar",
      "statusRowForName",
      "statusStyle",
      "statusTitle",
      "statusToCheckboxChar",
    ]);
  });
});

describe("generated schema statuses", () => {
  const generatedStatus = fc.constantFrom(
    ...TASK_SIGNIFIER_SCHEMA.statuses.map((row) => row.name),
  );
  const generatedChar = fc.constantFrom(
    ...TASK_SIGNIFIER_SCHEMA.statuses.flatMap((row) => row.chars),
  );

  it("round-trips every generated status through its checkbox character", () => {
    fc.assert(
      fc.property(generatedStatus, (status) => {
        const char = statusToCheckboxChar(status);
        expect(charsOf(status)).toContain(char);
        expect(statusFromCheckboxChar(char)).toBe(status);
        expect(parseTaskSignifiers("- [" + char + "] Task")?.status).toBe(
          status,
        );
      }),
      { seed: 349_101, numRuns: 100 },
    );
  });

  function charsOf(status: string): readonly string[] {
    return (
      TASK_SIGNIFIER_SCHEMA.statuses.find((row) => row.name === status)
        ?.chars ?? []
    );
  }

  it("parses every generated checkbox character to its schema status", () => {
    fc.assert(
      fc.property(generatedChar, (char) => {
        expect(statusFromCheckboxChar(char)).toBe(
          TASK_SIGNIFIER_SCHEMA.statuses.find((row) => row.chars.includes(char))
            ?.name,
        );
      }),
      { seed: 349_102, numRuns: 100 },
    );
  });

  it("returns to the start after a full cycle through the cycle statuses", () => {
    fc.assert(
      fc.property(fc.constantFrom(...TASK_STATUS_CYCLE), (start) => {
        const visited: string[] = [];
        let current = start;
        for (let i = 0; i < TASK_STATUS_CYCLE.length; i++) {
          visited.push(current);
          current = cycleStatus(current);
        }
        expect(current).toBe(start);
        expect(new Set(visited).size).toBe(TASK_STATUS_CYCLE.length);
        expect(visited).toEqual(
          TASK_STATUS_CYCLE.map(
            (_, i) =>
              TASK_STATUS_CYCLE[
                (TASK_STATUS_CYCLE.indexOf(start) + i) %
                  TASK_STATUS_CYCLE.length
              ],
          ),
        );
      }),
      { seed: 349_103, numRuns: 100 },
    );
  });

  it("preserves generated signifiers when the checkbox is rewritten to any schema status", () => {
    const generatedLine = fc.record({
      statusChar: generatedChar,
      priority: fc.option(
        fc.constantFrom(
          ...TASK_SIGNIFIER_SCHEMA.priorities.map((row) => row.name),
        ),
        { nil: undefined },
      ),
      due: fc.option(fc.constantFrom("2024-01-07", "2025-12-31"), {
        nil: undefined,
      }),
      tag: fc.option(fc.constantFrom("work", "urgent"), { nil: undefined }),
      targetStatus: generatedStatus,
    });
    fc.assert(
      fc.property(generatedLine, (g) => {
        let line = "- [" + g.statusChar + "] Task";
        if (g.priority !== undefined) line += " " + priorityEmoji(g.priority);
        if (g.due !== undefined) line += " " + dateEmoji("due") + g.due;
        if (g.tag !== undefined) line += " #" + g.tag;
        const before = parseTaskSignifiers(line);
        const edited = line.replace(
          "[" + g.statusChar + "]",
          "[" + statusToCheckboxChar(g.targetStatus) + "]",
        );
        const after = parseTaskSignifiers(edited);
        expect(after?.status).toBe(g.targetStatus);
        expect(after?.priority).toBe(before?.priority);
        expect(after?.due).toBe(before?.due);
        expect(after?.tags).toEqual(before?.tags);
      }),
      { seed: 349_104, numRuns: 100 },
    );
  });
});
