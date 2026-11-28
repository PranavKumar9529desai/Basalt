import { describe, expect, it } from "vitest";

import * as schemaModule from "../../src/input/task-signifier-schema";
import {
  cycleStatus,
  dateEmoji,
  priorityEmoji,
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
