import { describe, expect, it } from "vitest";
import {
  BUILTIN_FILE_PROPERTIES,
  compileFilterRule,
  groupKeyScalar,
  operatorsForKind,
  parseFilterValue,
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

describe("BUILTIN_FILE_PROPERTIES", () => {
  it("exposes all 14 Obsidian 1.15.0 file.* properties", () => {
    expect(BUILTIN_FILE_PROPERTIES).toHaveLength(14);
    const ids = BUILTIN_FILE_PROPERTIES.map((prop) => prop.id);
    expect(ids).toContain("file.file");
    expect(ids).toContain("file.name");
    expect(ids).toContain("file.basename");
    expect(ids).toContain("file.fullname");
    expect(ids).toContain("file.path");
    expect(ids).toContain("file.folder");
    expect(ids).toContain("file.ext");
    expect(ids).toContain("file.ctime");
    expect(ids).toContain("file.mtime");
    expect(ids).toContain("file.size");
    expect(ids).toContain("file.links");
    expect(ids).toContain("file.backlinks");
    expect(ids).toContain("file.embeds");
    expect(ids).toContain("file.tags");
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

describe("groupKeyScalar", () => {
  it("keeps group keys as plain scalars", () => {
    expect(groupKeyScalar({ type: "text", value: "done" })).toBe("done");
    expect(groupKeyScalar({ type: "number", value: 3 })).toBe(3);
    expect(groupKeyScalar({ type: "null" })).toBeNull();
    expect(groupKeyScalar({ type: "list", items: [] })).toBeUndefined();
  });
});
