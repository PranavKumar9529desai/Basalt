import { describe, expect, it } from "vitest";
import type { BaseResult } from "../types";
import {
  catalogPickerOptions,
  collectAvailableProperties,
  compileFilterRule,
  formatPropertyLabel,
  operatorsForKind,
  parseFilterValue,
  propertyKind,
  serializeFilterGroup,
  validateFilterExpression,
} from "./table";

describe("compileFilterRule", () => {
  it("compiles comparisons and contains", () => {
    expect(compileFilterRule("status", "==", "done")).toBe('status == "done"');
    expect(compileFilterRule("title", "contains", "note")).toBe('contains(title, "note")');
  });

  it("compiles file predicates as method calls", () => {
    expect(compileFilterRule("file.path", "hasTag", "work")).toBe('file.hasTag("work")');
    expect(compileFilterRule("file.path", "inFolder", "Notes")).toBe('file.inFolder("Notes")');
  });

  it("compiles negated file predicates", () => {
    expect(compileFilterRule("file.file", "!hasTag", "archive")).toBe('!file.hasTag("archive")');
    expect(compileFilterRule("file.file", "!inFolder", "Archive")).toBe('!file.inFolder("Archive")');
  });

  it("escapes embedded quotes", () => {
    expect(compileFilterRule("status", "==", 'a"b')).toBe('status == "a\\"b"');
  });
});

describe("property catalog helpers", () => {
  const result = {
    properties: [
      { id: "description", label: "Task", kind: "text", group: "task", icon: "list-todo", editable: true, identity: true, origin: "builtin" },
      { id: "due", label: "Due", kind: "date", group: "task", icon: "calendar", editable: true, identity: false, origin: "builtin" },
      { id: "completed", label: "Done", kind: "bool", group: "task", icon: "check", editable: true, identity: false, origin: "builtin" },
      { id: "line", label: "Line", kind: "number", group: "advanced", icon: "hash", editable: false, identity: false, origin: "builtin" },
    ],
    columns: [{ id: "description", name: "Task", kind: "text", editable: true }],
  } as BaseResult;

  it("collects available properties in catalog order", () => {
    expect(collectAvailableProperties(result)).toEqual([
      "description",
      "due",
      "completed",
      "line",
    ]);
  });

  it("labels from descriptors first, then formula and raw-id fallbacks", () => {
    expect(formatPropertyLabel("completed", result)).toBe("Done");
    expect(formatPropertyLabel("formula.score", result)).toBe("score");
    expect(formatPropertyLabel("customField", result)).toBe("customField");
  });

  it("reads kinds from descriptors", () => {
    expect(propertyKind(result, "due")).toBe("date");
    expect(propertyKind(result, "completed")).toBe("bool");
    expect(propertyKind(result, "missing")).toBeUndefined();
  });

  it("accepts editable InlineField descriptors in the generated catalog type", () => {
    const inlineResult = {
      properties: [
        { id: "rating", label: "Rating", kind: "number", group: "frontmatter", icon: "math", editable: true, identity: false, origin: "inlinefield" },
      ],
      columns: [{ id: "rating", name: "Rating", kind: "number", editable: true }],
    } as BaseResult;
    expect(collectAvailableProperties(inlineResult)).toEqual(["rating"]);
    expect(formatPropertyLabel("rating", inlineResult)).toBe("Rating");
    expect(propertyKind(inlineResult, "rating")).toBe("number");
  });

  it("builds prioritized flat picker options with resolvable icons", () => {
    const options = catalogPickerOptions(result);
    // Catalog order is the priority order: task fields first on a tasks
    // source, read-only internals last — no grouping headers.
    expect(options.map((option) => option.id)).toEqual([
      "description",
      "due",
      "completed",
      "line",
    ]);
    expect(options[0]).toMatchObject({ id: "description", label: "Task" });
    expect(options.find((option) => option.id === "due")?.icon).toBeDefined();
  });
});

describe("parseFilterValue and serializeFilterGroup", () => {
  it("round-trips nested and/or/not groups and falls back to expr mode", () => {
    const raw = {
      and: [
        'status == "done"',
        { or: ['file.hasTag("urgent")', "customFn(1, 2)"] },
      ],
    };
    const parsed = parseFilterValue(raw);
    expect(parsed.conjunction).toBe("and");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      kind: "rule",
      property: "status",
      operator: "==",
      value: "done",
    });
    const nested = parsed.items[1];
    expect(nested).toMatchObject({ kind: "group", conjunction: "or" });
    if (nested && nested.kind === "group") {
      expect(nested.items[0]).toMatchObject({
        kind: "rule",
        operator: "hasTag",
        value: "urgent",
      });
      expect(nested.items[1]).toMatchObject({
        kind: "expr",
        expression: "customFn(1, 2)",
      });
    }
    expect(serializeFilterGroup(parsed)).toEqual(raw);
  });

  it("serializes empty group to null", () => {
    expect(serializeFilterGroup({ id: "root", kind: "group", conjunction: "and", items: [] })).toBeNull();
  });
});

describe("operatorsForKind", () => {
  it("returns typed operators per kind", () => {
    expect(operatorsForKind("file.file", "text").some((op) => op.id === "hasTag")).toBe(true);
    expect(operatorsForKind("rating", "number").some((op) => op.id === ">=")).toBe(true);
    expect(operatorsForKind("done", "bool").some((op) => op.id === "isTrue")).toBe(true);
  });
});

describe("validateFilterExpression", () => {
  it("flags empty and unbalanced expressions", () => {
    expect(validateFilterExpression("")).not.toBeNull();
    expect(validateFilterExpression('status == "done')).not.toBeNull();
    expect(validateFilterExpression("(a == 1")).not.toBeNull();
    expect(validateFilterExpression('status == "done"')).toBeNull();
  });
});
