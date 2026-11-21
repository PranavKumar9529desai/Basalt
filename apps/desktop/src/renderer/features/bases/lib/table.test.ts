import { describe, expect, it } from "vitest";
import { compileFilterRule, groupKeyScalar } from "./table";

describe("compileFilterRule", () => {
  it("compiles comparisons and contains", () => {
    expect(compileFilterRule("status", "==", "done")).toBe('status == "done"');
    expect(compileFilterRule("title", "contains", "note")).toBe('contains(title, "note")');
  });

  it("compiles file predicates as method calls", () => {
    expect(compileFilterRule("file.path", "hasTag", "work")).toBe('file.hasTag("work")');
    expect(compileFilterRule("file.path", "inFolder", "Notes")).toBe('file.inFolder("Notes")');
  });

  it("escapes embedded quotes", () => {
    expect(compileFilterRule("status", "==", 'a"b')).toBe('status == "a\\"b"');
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
